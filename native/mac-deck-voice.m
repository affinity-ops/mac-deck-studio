#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#import <Speech/Speech.h>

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

@interface VoiceRunner : NSObject
@property (nonatomic, strong) SFSpeechRecognizer *recognizer;
@property (nonatomic, strong) AVAudioEngine *audioEngine;
@property (nonatomic, strong) SFSpeechAudioBufferRecognitionRequest *request;
@property (nonatomic, strong) SFSpeechRecognitionTask *task;
@property (nonatomic, strong) NSTimer *rotateTimer;
@property (nonatomic, assign) BOOL paused;
@property (nonatomic, assign) BOOL tapInstalled;
@property (nonatomic, copy) NSString *localeId;
@property (nonatomic, assign) BOOL onDevice;
@end

@implementation VoiceRunner

- (instancetype)initWithLocale:(NSString *)preferredLocale {
    self = [super init];
    if (self) {
        self.audioEngine = [[AVAudioEngine alloc] init];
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
            [self requestMicAndBegin];
        });
    }];
}

- (void)requestMicAndBegin {
    AVAuthorizationStatus micStatus = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
    if (micStatus == AVAuthorizationStatusAuthorized) {
        [self startStdinReader];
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
                [self startStdinReader];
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

- (void)startStdinReader {
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        char buf[1024];
        while (fgets(buf, sizeof(buf), stdin) != NULL) {
            NSString *line = [[NSString stringWithUTF8String:buf] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
            if ([line isEqualToString:@"PAUSE"]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    self.paused = YES;
                    [self stopSessionOnly];
                    emitJSON(@{@"type": @"status", @"state": @"paused"});
                });
            } else if ([line isEqualToString:@"RESUME"]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    self.paused = NO;
                    [self beginSession];
                });
            } else if ([line isEqualToString:@"ROTATE"]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (!self.paused) {
                        [self beginSession];
                    }
                });
            } else if ([line isEqualToString:@"QUIT"]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    [self stopSessionOnly];
                    exit(0);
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

    __weak typeof(self) weakSelf = self;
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
            // Rotate quietly on routine Apple 60s timeout or cancellation; report fatal errors
            NSInteger code = error.code;
            if (code != 216 && code != 203 && code != 1110) {
                emitJSON(@{
                    @"type": @"warn",
                    @"code": @(code),
                    @"message": error.localizedDescription ?: @"Speech recognition interrupted"
                });
            }
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                if (!strongSelf.paused) {
                    [strongSelf beginSession];
                }
            });
        }
    }];

    // Apple caps continuous speech tasks around 60s; rotate cleanly at 48s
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
        @"locale": self.localeId ?: @"en_GB",
        @"onDevice": @(self.onDevice)
    });
}

@end

int main(int argc, const char * argv[]) {
    @autoreleasepool {
        NSString *preferred = @"en_GB";
        if (argc >= 2 && argv[1] && strlen(argv[1]) > 0) {
            preferred = [NSString stringWithUTF8String:argv[1]];
        }
        VoiceRunner *runner = [[VoiceRunner alloc] initWithLocale:preferred];
        [runner start];
        [[NSRunLoop mainRunLoop] run];
    }
    return 0;
}
