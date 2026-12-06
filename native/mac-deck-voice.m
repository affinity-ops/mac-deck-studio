#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#import <Speech/Speech.h>
#import <CoreLocation/CoreLocation.h>
#import <stdint.h>
#import <unistd.h>

static void emitJSON(NSDictionary *dict) {
    NSError *err = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:dict options:0 error:&err];
    if (!data || err) return;
    NSString *line = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (!line) return;
    @synchronized([NSFileHandle fileHandleWithStandardOutput]) {
        fprintf(stdout, "%s\n", [line UTF8String]);
        fflush(stdout);
    }
}

static BOOL readExact(FILE *fp, uint8_t *buf, size_t n) {
    size_t got = 0;
    while (got < n) {
        size_t r = fread(buf + got, 1, n - got, fp);
        if (r == 0) return NO;
        got += r;
    }
    return YES;
}

@interface VoiceRunner : NSObject
@property (nonatomic, strong) SFSpeechRecognizer *recognizer;
@property (nonatomic, strong) AVAudioEngine *audioEngine;
@property (nonatomic, strong) SFSpeechAudioBufferRecognitionRequest *request;
@property (nonatomic, strong) SFSpeechRecognitionTask *task;
@property (nonatomic, strong) NSTimer *rotateTimer;
@property (nonatomic, strong) AVAudioFormat *pcmFormat;
@property (nonatomic, assign) BOOL pcmMode;
@property (nonatomic, assign) BOOL paused;
@property (nonatomic, assign) BOOL tapInstalled;
@property (nonatomic, copy) NSString *localeId;
@property (nonatomic, assign) BOOL onDevice;
@end

@implementation VoiceRunner

- (instancetype)initWithLocale:(NSString *)preferredLocale pcmMode:(BOOL)pcmMode {
    self = [super init];
    if (self) {
        self.pcmMode = pcmMode;
        self.audioEngine = pcmMode ? nil : [[AVAudioEngine alloc] init];
        self.pcmFormat = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatInt16
                                                          sampleRate:16000.0
                                                            channels:1
                                                         interleaved:YES];
        self.paused = NO;
        self.tapInstalled = NO;

        NSArray<NSString *> *candidates = @[
            preferredLocale ?: @"en_GB",
            [[NSLocale currentLocale] localeIdentifier] ?: @"en_GB",
            @"en_GB",
            @"en_US"
        ];

        SFSpeechRecognizer *chosen = nil;
        for (NSString *locId in candidates) {
            NSLocale *loc = [NSLocale localeWithLocaleIdentifier:locId];
            SFSpeechRecognizer *cand = [[SFSpeechRecognizer alloc] initWithLocale:loc];
            if (cand && cand.isAvailable && cand.supportsOnDeviceRecognition) {
                chosen = cand;
                self.localeId = locId;
                self.onDevice = YES;
                break;
            }
        }
        if (!chosen) {
            for (NSString *locId in candidates) {
                NSLocale *loc = [NSLocale localeWithLocaleIdentifier:locId];
                SFSpeechRecognizer *cand = [[SFSpeechRecognizer alloc] initWithLocale:loc];
                if (cand && cand.isAvailable) {
                    chosen = cand;
                    self.localeId = locId;
                    self.onDevice = cand.supportsOnDeviceRecognition;
                    break;
                }
            }
        }
        self.recognizer = chosen;
    }
    return self;
}

- (void)start {
    if (!self.recognizer) {
        emitJSON(@{
            @"type": @"error",
            @"code": @"unavailable",
            @"message": @"macOS Speech Recognition is unavailable. Enable Dictation in System Settings -> Keyboard."
        });
        exit(1);
    }

    [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (status != SFSpeechRecognizerAuthorizationStatusAuthorized) {
                emitJSON(@{
                    @"type": @"error",
                    @"code": @"speech_denied",
                    @"message": @"Grant Speech Recognition permission to Mac Deck Studio in System Settings -> Privacy & Security -> Speech Recognition."
                });
                exit(2);
            }
            if (self.pcmMode) {
                [self startFramedStdinReader];
                [self beginSession];
            } else {
                [self requestMicAndBegin];
            }
        });
    }];
}

- (void)requestMicAndBegin {
    AVAuthorizationStatus micStatus = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
    if (micStatus == AVAuthorizationStatusAuthorized) {
        [self startTextStdinReader];
        [self beginSession];
        return;
    }
    if (micStatus == AVAuthorizationStatusNotDetermined) {
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
            dispatch_async(dispatch_get_main_queue(), ^{
                if (!granted) {
                    emitJSON(@{
                        @"type": @"error",
                        @"code": @"mic_denied",
                        @"message": @"Grant Microphone permission to Mac Deck Studio in System Settings -> Privacy & Security -> Microphone."
                    });
                    exit(3);
                }
                [self startTextStdinReader];
                [self beginSession];
            });
        }];
        return;
    }
    emitJSON(@{
        @"type": @"error",
        @"code": @"mic_denied",
        @"message": @"Grant Microphone permission to Mac Deck Studio in System Settings -> Privacy & Security -> Microphone."
    });
    exit(3);
}

- (void)handleControlCommand:(NSString *)cmd {
    if ([cmd isEqualToString:@"PAUSE"]) {
        self.paused = YES;
        [self stopSessionOnly];
        emitJSON(@{@"type": @"status", @"state": @"paused"});
    } else if ([cmd isEqualToString:@"RESUME"]) {
        self.paused = NO;
        [self beginSession];
    } else if ([cmd isEqualToString:@"ROTATE"]) {
        if (!self.paused) {
            [self beginSession];
        }
    } else if ([cmd isEqualToString:@"QUIT"]) {
        [self stopSessionOnly];
        exit(0);
    }
}

- (void)startTextStdinReader {
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        char buf[1024];
        while (fgets(buf, sizeof(buf), stdin) != NULL) {
            NSString *line = [[NSString stringWithUTF8String:buf] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
            dispatch_async(dispatch_get_main_queue(), ^{
                [self handleControlCommand:line];
            });
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [self stopSessionOnly];
            exit(0);
        });
    });
}

- (void)startFramedStdinReader {
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_HIGH, 0), ^{
        uint8_t header[5];
        while (readExact(stdin, header, 5)) {
            uint8_t msgType = header[0];
            uint32_t len = ((uint32_t)header[1] << 24) |
                           ((uint32_t)header[2] << 16) |
                           ((uint32_t)header[3] << 8) |
                           ((uint32_t)header[4]);
            if (len == 0 || len > 524288) {
                break;
            }
            NSMutableData *payload = [NSMutableData dataWithLength:len];
            if (!readExact(stdin, (uint8_t *)payload.mutableBytes, len)) {
                break;
            }
            if (msgType == 1) {
                // Raw 16kHz 16-bit mono PCM audio chunk from Echo Show 5
                if (!self.paused && self.request && len >= 2) {
                    AVAudioFrameCount frames = (AVAudioFrameCount)(len / 2);
                    AVAudioPCMBuffer *pcmBuf = [[AVAudioPCMBuffer alloc] initWithPCMFormat:self.pcmFormat frameCapacity:frames];
                    if (pcmBuf && pcmBuf.int16ChannelData) {
                        memcpy(pcmBuf.int16ChannelData[0], payload.bytes, (size_t)frames * 2);
                        pcmBuf.frameLength = frames;
                        SFSpeechAudioBufferRecognitionRequest *req = self.request;
                        if (req) {
                            [req appendAudioPCMBuffer:pcmBuf];
                        }
                    }
                }
            } else if (msgType == 2) {
                NSString *cmd = [[NSString alloc] initWithData:payload encoding:NSUTF8StringEncoding];
                NSString *trimmed = [cmd stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
                dispatch_async(dispatch_get_main_queue(), ^{
                    [self handleControlCommand:trimmed];
                });
            }
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [self stopSessionOnly];
            exit(0);
        });
    });
}

- (void)stopSessionOnly {
    if (self.rotateTimer) {
        [self.rotateTimer invalidate];
        self.rotateTimer = nil;
    }
    if (self.task) {
        [self.task cancel];
        self.task = nil;
    }
    if (self.request) {
        [self.request endAudio];
        self.request = nil;
    }
    if (!self.pcmMode && self.audioEngine) {
        if (self.audioEngine.isRunning) {
            [self.audioEngine stop];
        }
        if (self.tapInstalled) {
            @try {
                [[self.audioEngine inputNode] removeTapOnBus:0];
            } @catch (NSException *ex) {
                (void)ex;
            }
            self.tapInstalled = NO;
        }
    }
}

- (void)beginSession {
    if (self.paused) return;
    [self stopSessionOnly];

    self.request = [[SFSpeechAudioBufferRecognitionRequest alloc] init];
    self.request.shouldReportPartialResults = YES;
    if (@available(macOS 10.15, *)) {
        if (self.onDevice) {
            self.request.requiresOnDeviceRecognition = YES;
        }
    }

    __weak typeof(self) weakSelf = self;
    if (!self.pcmMode) {
        AVAudioInputNode *inputNode = [self.audioEngine inputNode];
        AVAudioFormat *format = [inputNode outputFormatForBus:0];
        if (!format || format.sampleRate <= 0) {
            emitJSON(@{
                @"type": @"error",
                @"code": @"no_mic",
                @"message": @"No active microphone input format detected on this Mac."
            });
            return;
        }

        [inputNode installTapOnBus:0 bufferSize:1024 format:format block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
            (void)when;
            __strong typeof(weakSelf) strongSelf = weakSelf;
            if (strongSelf && strongSelf.request && !strongSelf.paused) {
                [strongSelf.request appendAudioPCMBuffer:buffer];
            }
        }];
        self.tapInstalled = YES;

        [self.audioEngine prepare];
        NSError *engineErr = nil;
        if (![self.audioEngine startAndReturnError:&engineErr]) {
            emitJSON(@{
                @"type": @"error",
                @"code": @"audio_start",
                @"message": engineErr.localizedDescription ?: @"Could not start audio engine"
            });
            return;
        }
    }

    self.task = [self.recognizer recognitionTaskWithRequest:self.request resultHandler:^(SFSpeechRecognitionResult *result, NSError *error) {
        __strong typeof(weakSelf) strongSelf = weakSelf;
        if (!strongSelf || strongSelf.paused) return;

        if (result) {
            NSString *text = result.bestTranscription.formattedString ?: @"";
            if (text.length > 0) {
                emitJSON(@{
                    @"type": result.isFinal ? @"final" : @"partial",
                    @"text": text
                });
            }
            if (result.isFinal) {
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.12 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                    if (!strongSelf.paused) {
                        [strongSelf beginSession];
                    }
                });
                return;
            }
        }
        if (error) {
            NSInteger code = error.code;
            if (code != 216 && code != 203 && code != 1110) {
                emitJSON(@{
                    @"type": @"warn",
                    @"code": @(code),
                    @"message": error.localizedDescription ?: @"Speech recognition interrupted"
                });
            }
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.45 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                if (!strongSelf.paused) {
                    [strongSelf beginSession];
                }
            });
        }
    }];

    self.rotateTimer = [NSTimer scheduledTimerWithTimeInterval:48.0 repeats:NO block:^(NSTimer *timer) {
        (void)timer;
        __strong typeof(weakSelf) strongSelf = weakSelf;
        if (strongSelf && !strongSelf.paused) {
            [strongSelf beginSession];
        }
    }];

    emitJSON(@{
        @"type": @"status",
        @"state": @"listening",
        @"mode": self.pcmMode ? @"pcm" : @"mic",
        @"locale": self.localeId ?: @"en_GB",
        @"onDevice": @(self.onDevice)
    });
}

@end

@interface LocationFetcher : NSObject <CLLocationManagerDelegate>
@property (nonatomic, strong) CLLocationManager *manager;
@property (nonatomic, strong) CLGeocoder *geocoder;
@property (nonatomic, assign) BOOL finished;
@property (nonatomic, assign) BOOL requestedUpdate;
@end

@implementation LocationFetcher

- (void)start {
    self.finished = NO;
    self.requestedUpdate = NO;
    self.geocoder = [[CLGeocoder alloc] init];
    self.manager = [[CLLocationManager alloc] init];
    self.manager.delegate = self;
    self.manager.desiredAccuracy = kCLLocationAccuracyKilometer;

    if (![CLLocationManager locationServicesEnabled]) {
        [self finishWithError:@"Location Services disabled" code:@"disabled"];
        return;
    }

    CLAuthorizationStatus st = kCLAuthorizationStatusNotDetermined;
    if (@available(macOS 11.0, *)) {
        st = self.manager.authorizationStatus;
    } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        st = [CLLocationManager authorizationStatus];
#pragma clang diagnostic pop
    }

    if (st == kCLAuthorizationStatusDenied || st == kCLAuthorizationStatusRestricted) {
        [self finishWithError:@"Location permission denied" code:@"denied"];
        return;
    }

    if (st == kCLAuthorizationStatusNotDetermined) {
        if ([self.manager respondsToSelector:@selector(requestWhenInUseAuthorization)]) {
            [self.manager requestWhenInUseAuthorization];
        }
    }
    self.requestedUpdate = YES;
    [self.manager startUpdatingLocation];

    double timeoutSec = (st == kCLAuthorizationStatusNotDetermined) ? 15.0 : 8.0;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(timeoutSec * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        if (!self.finished) {
            [self finishWithError:@"Location timeout" code:@"timeout"];
        }
    });
}

- (void)handleAuthChange:(CLAuthorizationStatus)st {
    if (self.finished) return;
    if (st == kCLAuthorizationStatusDenied || st == kCLAuthorizationStatusRestricted) {
        [self finishWithError:@"Location permission denied" code:@"denied"];
        return;
    }
    if (st == kCLAuthorizationStatusAuthorizedAlways) {
        self.requestedUpdate = YES;
        [self.manager startUpdatingLocation];
    }
}

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    if (@available(macOS 11.0, *)) {
        [self handleAuthChange:manager.authorizationStatus];
    }
}

- (void)locationManager:(CLLocationManager *)manager didChangeAuthorizationStatus:(CLAuthorizationStatus)status {
    (void)manager;
    [self handleAuthChange:status];
}

- (void)finishWithError:(NSString *)msg code:(NSString *)code {
    if (self.finished) return;
    self.finished = YES;
    [self.manager stopUpdatingLocation];
    NSInteger st = 0;
    if (@available(macOS 11.0, *)) {
        st = (NSInteger)self.manager.authorizationStatus;
    }
    emitJSON(@{
        @"ok": @NO,
        @"code": code ?: @"error",
        @"authStatus": @(st),
        @"error": msg ?: @"Location unavailable"
    });
    exit(1);
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
    if (self.finished || locations.count == 0) return;
    CLLocation *loc = locations.lastObject;
    if (!loc) return;
    self.finished = YES;
    [manager stopUpdatingLocation];

    double lat = loc.coordinate.latitude;
    double lon = loc.coordinate.longitude;
    [self.geocoder reverseGeocodeLocation:loc completionHandler:^(NSArray<CLPlacemark *> *placemarks, NSError *error) {
        (void)error;
        CLPlacemark *pm = placemarks.firstObject;
        NSString *city = pm.locality ?: pm.subLocality ?: pm.subAdministrativeArea ?: pm.administrativeArea ?: @"";
        emitJSON(@{
            @"ok": @YES,
            @"city": city,
            @"lat": @(lat),
            @"lon": @(lon)
        });
        exit(0);
    }];
}

- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    (void)manager;
    if (error && error.code == kCLErrorLocationUnknown) {
        return; // Keep waiting briefly for Wi-Fi triangulation fix
    }
    if (error && error.code == kCLErrorDenied) {
        [self finishWithError:@"Location permission denied" code:@"denied"];
        return;
    }
    [self finishWithError:error.localizedDescription ?: @"Location unavailable" code:@"error"];
}

@end

int main(int argc, const char * argv[]) {
    @autoreleasepool {
        if (argc >= 2 && argv[1] && strcmp(argv[1], "--locate") == 0) {
            LocationFetcher *fetcher = [[LocationFetcher alloc] init];
            [fetcher start];
            [[NSRunLoop mainRunLoop] run];
            return 0;
        }
        NSString *preferred = @"en_GB";
        BOOL pcmMode = NO;
        if (argc >= 2 && argv[1] && strlen(argv[1]) > 0) {
            preferred = [NSString stringWithUTF8String:argv[1]];
        }
        if (argc >= 3 && argv[2] && strcmp(argv[2], "pcm") == 0) {
            pcmMode = YES;
        }
        VoiceRunner *runner = [[VoiceRunner alloc] initWithLocale:preferred pcmMode:pcmMode];
        [runner start];
        [[NSRunLoop mainRunLoop] run];
    }
    return 0;
}
