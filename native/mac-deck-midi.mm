#define NAPI_VERSION 4
#include <node_api.h>
#include <CoreMIDI/CoreMIDI.h>
#include <CoreFoundation/CoreFoundation.h>
#include <cstdint>
#include <cstring>

static MIDIClientRef gMidiClient = 0;
static MIDIEndpointRef gMidiSource = 0;
static bool gMidiReady = false;

static bool ensureMidiSource() {
    if (gMidiReady && gMidiSource != 0) return true;
    CFStringRef clientName = CFSTR("Mac Deck Studio MIDI");
    CFStringRef sourceName = CFSTR("Mac Deck Studio");
    OSStatus s1 = MIDIClientCreate(clientName, nullptr, nullptr, &gMidiClient);
    if (s1 != noErr) return false;
    OSStatus s2 = MIDISourceCreate(gMidiClient, sourceName, &gMidiSource);
    if (s2 != noErr) {
        MIDIClientDispose(gMidiClient);
        gMidiClient = 0;
        return false;
    }
    gMidiReady = true;
    return true;
}

static bool sendRawBytes(const uint8_t *bytes, size_t len) {
    if (!ensureMidiSource() || !bytes || len == 0 || len > 3) return false;
    Byte buffer[64];
    MIDIPacketList *pktList = reinterpret_cast<MIDIPacketList *>(buffer);
    MIDIPacket *pkt = MIDIPacketListInit(pktList);
    pkt = MIDIPacketListAdd(pktList, sizeof(buffer), pkt, 0, len, bytes);
    if (!pkt) return false;
    return MIDIReceived(gMidiSource, pktList) == noErr;
}

static int32_t getIntArg(napi_env env, napi_value val, int32_t fallback) {
    int32_t out = fallback;
    if (napi_get_value_int32(env, val, &out) != napi_ok) return fallback;
    return out;
}

static napi_value jsGetStatus(napi_env env, napi_callback_info info) {
    (void)info;
    bool ok = ensureMidiSource();
    napi_value obj;
    napi_create_object(env, &obj);
    napi_value vOk, vPort;
    napi_get_boolean(env, ok, &vOk);
    napi_create_string_utf8(env, "Mac Deck Studio", NAPI_AUTO_LENGTH, &vPort);
    napi_set_named_property(env, obj, "available", vOk);
    napi_set_named_property(env, obj, "portName", vPort);
    return obj;
}

static napi_value jsSendCC(napi_env env, napi_callback_info info) {
    size_t argc = 3;
    napi_value argv[3];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    int32_t ch = argc > 0 ? getIntArg(env, argv[0], 1) : 1;
    int32_t cc = argc > 1 ? getIntArg(env, argv[1], 1) : 1;
    int32_t val = argc > 2 ? getIntArg(env, argv[2], 0) : 0;

    if (ch < 1) ch = 1;
    if (ch > 16) ch = 16;
    if (cc < 0) cc = 0;
    if (cc > 127) cc = 127;
    if (val < 0) val = 0;
    if (val > 127) val = 127;

    uint8_t msg[3] = {
        static_cast<uint8_t>(0xB0 | ((ch - 1) & 0x0F)),
        static_cast<uint8_t>(cc & 0x7F),
        static_cast<uint8_t>(val & 0x7F)
    };
    bool ok = sendRawBytes(msg, 3);
    napi_value res;
    napi_get_boolean(env, ok, &res);
    return res;
}

static napi_value jsSendNote(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value argv[4];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    int32_t ch = argc > 0 ? getIntArg(env, argv[0], 1) : 1;
    int32_t note = argc > 1 ? getIntArg(env, argv[1], 60) : 60;
    int32_t vel = argc > 2 ? getIntArg(env, argv[2], 100) : 100;
    bool isOn = true;
    if (argc > 3) napi_get_value_bool(env, argv[3], &isOn);

    if (ch < 1) ch = 1;
    if (ch > 16) ch = 16;
    if (note < 0) note = 0;
    if (note > 127) note = 127;
    if (vel < 0) vel = 0;
    if (vel > 127) vel = 127;

    uint8_t status = static_cast<uint8_t>((isOn ? 0x90 : 0x80) | ((ch - 1) & 0x0F));
    uint8_t msg[3] = {
        status,
        static_cast<uint8_t>(note & 0x7F),
        static_cast<uint8_t>(isOn ? (vel & 0x7F) : 0)
    };
    bool ok = sendRawBytes(msg, 3);
    napi_value res;
    napi_get_boolean(env, ok, &res);
    return res;
}

static napi_value jsSendProgram(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    int32_t ch = argc > 0 ? getIntArg(env, argv[0], 1) : 1;
    int32_t prog = argc > 1 ? getIntArg(env, argv[1], 0) : 0;

    if (ch < 1) ch = 1;
    if (ch > 16) ch = 16;
    if (prog < 0) prog = 0;
    if (prog > 127) prog = 127;

    uint8_t msg[2] = {
        static_cast<uint8_t>(0xC0 | ((ch - 1) & 0x0F)),
        static_cast<uint8_t>(prog & 0x7F)
    };
    bool ok = sendRawBytes(msg, 2);
    napi_value res;
    napi_get_boolean(env, ok, &res);
    return res;
}

static napi_value initModule(napi_env env, napi_value exports) {
    napi_property_descriptor props[] = {
        { "getStatus", nullptr, jsGetStatus, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "sendCC", nullptr, jsSendCC, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "sendNote", nullptr, jsSendNote, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "sendProgram", nullptr, jsSendProgram, nullptr, nullptr, nullptr, napi_default, nullptr }
    };
    napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, initModule)
