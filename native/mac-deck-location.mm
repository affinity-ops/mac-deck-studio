#define NAPI_VERSION 4
#include <node_api.h>
#import <Foundation/Foundation.h>
#import <CoreLocation/CoreLocation.h>
#include <string>

struct LocResultPayload {
    bool ok;
    double lat;
    double lon;
    int authStatus;
    std::string city;
    std::string code;
    std::string error;
};

static void callJsCallback(napi_env env, napi_value js_cb, void *context, void *data) {
    (void)context;
    LocResultPayload *p = static_cast<LocResultPayload *>(data);
    if (!env || !js_cb || !p) {
        delete p;
        return;
    }

    napi_value obj;
    napi_create_object(env, &obj);

    napi_value vOk, vLat, vLon, vAuth, vCity, vCode, vErr;
    napi_get_boolean(env, p->ok, &vOk);
    napi_create_double(env, p->lat, &vLat);
    napi_create_double(env, p->lon, &vLon);
    napi_create_int32(env, p->authStatus, &vAuth);
    napi_create_string_utf8(env, p->city.c_str(), p->city.size(), &vCity);
    napi_create_string_utf8(env, p->code.c_str(), p->code.size(), &vCode);
    napi_create_string_utf8(env, p->error.c_str(), p->error.size(), &vErr);

    napi_set_named_property(env, obj, "ok", vOk);
    napi_set_named_property(env, obj, "lat", vLat);
    napi_set_named_property(env, obj, "lon", vLon);
    napi_set_named_property(env, obj, "authStatus", vAuth);
    napi_set_named_property(env, obj, "city", vCity);
    napi_set_named_property(env, obj, "code", vCode);
    napi_set_named_property(env, obj, "error", vErr);

    napi_value global;
    napi_get_global(env, &global);
    napi_call_function(env, global, js_cb, 1, &obj, nullptr);

    delete p;
}

@interface MacDeckLocationController : NSObject <CLLocationManagerDelegate>
@property (nonatomic, strong) CLLocationManager *manager;
@property (nonatomic, strong) CLGeocoder *geocoder;
@property (nonatomic, assign) napi_threadsafe_function listenerTsfn;
@property (nonatomic, assign) napi_threadsafe_function pendingTsfn;
@property (nonatomic, assign) BOOL awaitingFix;
@property (nonatomic, assign) BOOL reverseGeocoding;
@end

@implementation MacDeckLocationController

+ (instancetype)shared {
    static MacDeckLocationController *inst = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        inst = [[MacDeckLocationController alloc] init];
    });
    return inst;
}

- (void)ensureManager {
    if (!self.geocoder) {
        self.geocoder = [[CLGeocoder alloc] init];
    }
    if (!self.manager) {
        self.manager = [[CLLocationManager alloc] init];
        self.manager.delegate = self;
        self.manager.desiredAccuracy = kCLLocationAccuracyKilometer;
    }
}

- (CLAuthorizationStatus)currentAuthStatus {
    [self ensureManager];
    if (@available(macOS 11.0, *)) {
        return self.manager.authorizationStatus;
    }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    return [CLLocationManager authorizationStatus];
#pragma clang diagnostic pop
}

- (void)emitPayload:(LocResultPayload *)payload releasePending:(BOOL)releasePending {
    if (self.pendingTsfn && releasePending) {
        napi_threadsafe_function fn = self.pendingTsfn;
        self.pendingTsfn = nullptr;
        LocResultPayload *copy = new LocResultPayload(*payload);
        napi_call_threadsafe_function(fn, copy, napi_tsfn_nonblocking);
        napi_release_threadsafe_function(fn, napi_tsfn_release);
    }
    if (self.listenerTsfn && payload->ok) {
        LocResultPayload *copy = new LocResultPayload(*payload);
        napi_call_threadsafe_function(self.listenerTsfn, copy, napi_tsfn_nonblocking);
    }
    delete payload;
}

- (void)requestLocationWithTsfn:(napi_threadsafe_function)tsfn timeoutSec:(double)timeoutSec {
    dispatch_async(dispatch_get_main_queue(), ^{
        [self ensureManager];

        if (self.pendingTsfn) {
            napi_release_threadsafe_function(self.pendingTsfn, napi_tsfn_release);
            self.pendingTsfn = nullptr;
        }
        self.pendingTsfn = tsfn;
        self.awaitingFix = YES;
        self.reverseGeocoding = NO;

        if (![CLLocationManager locationServicesEnabled]) {
            self.awaitingFix = NO;
            auto *p = new LocResultPayload{false, 0.0, 0.0, 0, "", "disabled", "Location Services disabled in macOS System Settings"};
            [self emitPayload:p releasePending:YES];
            return;
        }

        CLAuthorizationStatus st = [self currentAuthStatus];
        if (st == kCLAuthorizationStatusDenied || st == kCLAuthorizationStatusRestricted) {
            self.awaitingFix = NO;
            auto *p = new LocResultPayload{false, 0.0, 0.0, (int)st, "", "denied", "Location permission denied for Mac Deck Studio"};
            [self emitPayload:p releasePending:YES];
            return;
        }

        if (st == kCLAuthorizationStatusNotDetermined) {
            if ([self.manager respondsToSelector:@selector(requestWhenInUseAuthorization)]) {
                [self.manager requestWhenInUseAuthorization];
            }
        }
        [self.manager startUpdatingLocation];

        napi_threadsafe_function captured = tsfn;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(timeoutSec * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            if (self.pendingTsfn == captured && !self.reverseGeocoding) {
                CLAuthorizationStatus curSt = [self currentAuthStatus];
                NSString *code = (curSt == kCLAuthorizationStatusNotDetermined) ? @"not_determined" : @"timeout";
                auto *p = new LocResultPayload{
                    false, 0.0, 0.0, (int)curSt, "",
                    std::string([code UTF8String]),
                    curSt == kCLAuthorizationStatusNotDetermined
                        ? "Waiting for macOS Location Services approval"
                        : "Timed out waiting for macOS CoreLocation fix"
                };
                [self emitPayload:p releasePending:YES];
            }
        });
    });
}

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    CLAuthorizationStatus st = [self currentAuthStatus];
    if (st == kCLAuthorizationStatusDenied || st == kCLAuthorizationStatusRestricted) {
        self.awaitingFix = NO;
        [manager stopUpdatingLocation];
        auto *p = new LocResultPayload{false, 0.0, 0.0, (int)st, "", "denied", "Location permission denied"};
        [self emitPayload:p releasePending:YES];
        return;
    }
    if (st == kCLAuthorizationStatusAuthorizedAlways || (int)st == 4) {
        self.awaitingFix = YES;
        [manager startUpdatingLocation];
    }
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
    if (locations.count == 0 || self.reverseGeocoding) return;
    CLLocation *loc = locations.lastObject;
    if (!loc) return;

    self.awaitingFix = NO;
    self.reverseGeocoding = YES;
    [manager stopUpdatingLocation];

    double lat = loc.coordinate.latitude;
    double lon = loc.coordinate.longitude;
    int st = (int)[self currentAuthStatus];

    [self.geocoder reverseGeocodeLocation:loc completionHandler:^(NSArray<CLPlacemark *> *placemarks, NSError *error) {
        (void)error;
        CLPlacemark *pm = placemarks.firstObject;
        NSString *city = pm.locality ?: pm.subLocality ?: pm.subAdministrativeArea ?: pm.administrativeArea ?: @"";
        dispatch_async(dispatch_get_main_queue(), ^{
            self.reverseGeocoding = NO;
            auto *p = new LocResultPayload{
                true, lat, lon, st,
                std::string([city UTF8String]),
                "ok",
                ""
            };
            [self emitPayload:p releasePending:YES];
        });
    }];
}

- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    (void)manager;
    if (error && error.code == kCLErrorLocationUnknown) {
        return; // Keep waiting for Wi-Fi triangulation
    }
    CLAuthorizationStatus st = [self currentAuthStatus];
    if (error && error.code == kCLErrorDenied && st == kCLAuthorizationStatusNotDetermined) {
        // Keep waiting while user clicks Allow on the macOS prompt
        return;
    }
    self.awaitingFix = NO;
    [self.manager stopUpdatingLocation];
    std::string code = (error && error.code == kCLErrorDenied) ? "denied" : "error";
    std::string msg = error && error.localizedDescription ? std::string([error.localizedDescription UTF8String]) : "Location failed";
    auto *p = new LocResultPayload{false, 0.0, 0.0, (int)st, "", code, msg};
    [self emitPayload:p releasePending:YES];
}

@end

static napi_value jsGetLocation(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    if (argc < 1) {
        napi_throw_type_error(env, nullptr, "Callback function required");
        return nullptr;
    }
    double timeoutSec = 10.0;
    if (argc >= 2) {
        double v = 0;
        if (napi_get_value_double(env, argv[1], &v) == napi_ok && v >= 2.0 && v <= 60.0) {
            timeoutSec = v;
        }
    }

    napi_value resourceName;
    napi_create_string_utf8(env, "MacDeckLocation", NAPI_AUTO_LENGTH, &resourceName);
    napi_threadsafe_function tsfn = nullptr;
    napi_status st = napi_create_threadsafe_function(
        env, argv[0], nullptr, resourceName, 0, 1,
        nullptr, nullptr, nullptr, callJsCallback, &tsfn
    );
    if (st != napi_ok || !tsfn) {
        napi_throw_error(env, nullptr, "Failed to create threadsafe callback");
        return nullptr;
    }

    [[MacDeckLocationController shared] requestLocationWithTsfn:tsfn timeoutSec:timeoutSec];
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value jsSetUpdateListener(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    if (argc < 1) return nullptr;

    napi_value resourceName;
    napi_create_string_utf8(env, "MacDeckLocationListener", NAPI_AUTO_LENGTH, &resourceName);
    napi_threadsafe_function tsfn = nullptr;
    if (napi_create_threadsafe_function(
            env, argv[0], nullptr, resourceName, 0, 1,
            nullptr, nullptr, nullptr, callJsCallback, &tsfn) == napi_ok && tsfn) {
        napi_unref_threadsafe_function(env, tsfn);
        dispatch_async(dispatch_get_main_queue(), ^{
            MacDeckLocationController *ctrl = [MacDeckLocationController shared];
            if (ctrl.listenerTsfn) {
                napi_release_threadsafe_function(ctrl.listenerTsfn, napi_tsfn_release);
            }
            ctrl.listenerTsfn = tsfn;
        });
    }
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value initAddon(napi_env env, napi_value exports) {
    napi_value fnGet, fnListen;
    napi_create_function(env, "getLocation", NAPI_AUTO_LENGTH, jsGetLocation, nullptr, &fnGet);
    napi_create_function(env, "setUpdateListener", NAPI_AUTO_LENGTH, jsSetUpdateListener, nullptr, &fnListen);
    napi_set_named_property(env, exports, "getLocation", fnGet);
    napi_set_named_property(env, exports, "setUpdateListener", fnListen);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, initAddon)
