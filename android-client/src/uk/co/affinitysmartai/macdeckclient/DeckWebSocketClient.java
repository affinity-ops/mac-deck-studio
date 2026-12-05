package uk.co.affinitysmartai.macdeckclient;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.util.Base64;
import android.util.LruCache;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

public final class DeckWebSocketClient {
    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final String BONJOUR_SERVICE_TYPE = "_macdeck._tcp.";
    private static final int MAX_INCOMING_FRAME_BYTES = 16 * 1024 * 1024;
    private static final int HEARTBEAT_INTERVAL_MS = 8000;
    private static final int SOCKET_READ_TIMEOUT_MS = 22000;

    public enum ConnectionState {
        CONNECTING,
        CONNECTED_USB,
        CONNECTED_WIFI,
        BLOCKED_403,
        UNAUTHORIZED,
        DISCONNECTED
    }

    public interface Listener {
        void onStateChanged(ConnectionState state, String statusText, String connectedHost);
        void onConfigReceived(DeckModels.GridConfig config);
        void onButtonsReceived(DeckModels.PagePayload payload);
        void onVoiceStateReceived(DeckModels.VoiceState voiceState);
        void onAmbientStateReceived(DeckModels.AmbientState ambientState);
        void onToastReceived(String message, boolean isError);
        void onEnterAmbientRequested();
    }

    public interface DiscoveryCallback {
        void onResult(DeckModels.DiscoveredHost host);
    }

    public interface ApkDownloadCallback {
        void onComplete(File apkFile, String error);
    }

    private final Listener listener;
    private final SecureRandom random = new SecureRandom();
    private final Object writeLock = new Object();
    private final Object sleepLock = new Object();
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final ExecutorService sendExecutor = Executors.newSingleThreadExecutor();

    private final LruCache<String, Bitmap> bitmapCache = new LruCache<String, Bitmap>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, Bitmap value) {
            return value == null ? 1 : value.getByteCount();
        }
    };

    private volatile String lanHost = "";
    private volatile int port = 8191;
    private volatile boolean preferUsb = true;
    private volatile String clientId = "macdeck-android";
    private volatile String token = "";

    private volatile Socket activeSocket = null;
    private volatile OutputStream activeOut = null;
    private volatile String activeHost = null;
    private volatile boolean connected = false;
    private Thread loopThread;

    public DeckWebSocketClient(Listener listener) {
        this.listener = listener;
    }

    public void configure(String lanHost, int port, boolean preferUsb, String clientId, String token) {
        this.lanHost = lanHost == null ? "" : lanHost.trim();
        this.port = (port >= 1024 && port <= 65535) ? port : 8191;
        this.preferUsb = preferUsb;
        this.clientId = (clientId == null || clientId.trim().isEmpty()) ? "macdeck-android" : clientId.trim();
        this.token = token == null ? "" : token.trim();
    }

    public void start() {
        if (running.compareAndSet(false, true)) {
            loopThread = new Thread(this::connectionLoop, "MacDeckWsLoop");
            loopThread.start();
        }
    }

    public void stop() {
        running.set(false);
        closeActiveSocket();
        wakeSleep();
        if (loopThread != null) {
            loopThread.interrupt();
        }
    }

    public void destroy() {
        stop();
        sendExecutor.shutdownNow();
        bitmapCache.evictAll();
    }

    public void reconnectNow() {
        closeActiveSocket();
        wakeSleep();
    }

    public boolean isConnected() {
        return connected;
    }

    public String getActiveHost() {
        return activeHost;
    }

    public int getPort() {
        return port;
    }

    private void enqueueJson(JSONObject obj) {
        final String payload = obj.toString();
        sendExecutor.execute(() -> {
            try {
                sendText(payload);
            } catch (Exception ignored) {
                // Reader loop handles disconnect
            }
        });
    }

    public void sendButtonPress(int row, int col) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "BUTTON_PRESS");
            obj.put("Message", row + "_" + col);
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendButtonLongPress(int row, int col) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "BUTTON_LONG_PRESS");
            obj.put("Message", row + "_" + col);
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendPageNext() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "PAGE_NEXT");
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendPagePrev() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "PAGE_PREV");
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendSetPage(String pageName) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "SET_PAGE");
            obj.put("Message", pageName);
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendSetVolume(int volume) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "SET_VOLUME");
            obj.put("Volume", Math.max(0, Math.min(100, volume)));
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendMediaCmd(String cmd) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "MEDIA_CMD");
            obj.put("Cmd", cmd);
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendVoiceAction(String action) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "VOICE_ACTION");
            obj.put("Action", action);
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    public void sendRequestAmbient() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("Method", "REQUEST_AMBIENT");
            enqueueJson(obj);
        } catch (Exception ignored) {}
    }

    private void connectionLoop() {
        int backoffMs = 1200;
        while (running.get()) {
            List<String> candidates = buildCandidateHosts();
            boolean hadConnectedSession = false;
            boolean saw403 = false;
            boolean sawUnauthorized = false;
            String lastBlockedHost = null;

            for (String host : candidates) {
                if (!running.get()) return;
                boolean isUsb = "127.0.0.1".equals(host);
                listener.onStateChanged(
                    ConnectionState.CONNECTING,
                    isUsb ? "Trying USB Direct (127.0.0.1:" + port + ")..." : "Connecting to " + host + ":" + port + "...",
                    host
                );

                SessionOutcome outcome = runSingleSession(host, port, isUsb);
                if (outcome == SessionOutcome.CONNECTED_THEN_CLOSED) {
                    hadConnectedSession = true;
                    backoffMs = 1000;
                    break;
                } else if (outcome == SessionOutcome.BLOCKED_403) {
                    saw403 = true;
                    lastBlockedHost = host;
                } else if (outcome == SessionOutcome.UNAUTHORIZED) {
                    sawUnauthorized = true;
                    lastBlockedHost = host;
                }
            }

            if (!running.get()) return;

            if (saw403) {
                String myIp = getLocalDeviceIp();
                String hint = myIp != null
                    ? "Blocked by Mac Deck Studio (403). Add " + myIp + " or enable Local Wi-Fi in Mac Deck Studio Settings."
                    : "Blocked by Mac Deck Studio IP allowlist (403). Enable Local Wi-Fi in Mac Deck Studio Settings.";
                listener.onStateChanged(ConnectionState.BLOCKED_403, hint, lastBlockedHost);
                backoffMs = 4000;
            } else if (sawUnauthorized) {
                listener.onStateChanged(
                    ConnectionState.UNAUTHORIZED,
                    "Pairing rejected by Mac Deck Studio. Enable Auto-Pair or enter your Pairing Token in Settings.",
                    lastBlockedHost
                );
                backoffMs = 4000;
            } else if (!hadConnectedSession) {
                listener.onStateChanged(ConnectionState.DISCONNECTED, buildRetrySummary(candidates), null);
                backoffMs = Math.min(3500, backoffMs + 400);
            } else {
                listener.onStateChanged(ConnectionState.DISCONNECTED, "Connection lost. Reconnecting...", null);
            }

            sleepInterruptibly(backoffMs);
        }
    }

    private List<String> buildCandidateHosts() {
        List<String> list = new ArrayList<>();
        String wifi = lanHost;
        boolean hasWifi = wifi != null && !wifi.isEmpty() && !"127.0.0.1".equals(wifi);
        if (preferUsb) {
            list.add("127.0.0.1");
            if (hasWifi) list.add(wifi);
        } else {
            if (hasWifi) list.add(wifi);
            list.add("127.0.0.1");
        }
        return list;
    }

    private String buildRetrySummary(List<String> candidates) {
        if (candidates.size() == 1 && "127.0.0.1".equals(candidates.get(0))) {
            return "Waiting for Mac Deck Studio on USB (127.0.0.1:" + port + "). Tap Find Mac for Wi-Fi.";
        }
        StringBuilder sb = new StringBuilder("Waiting for Mac Deck Studio (");
        for (int i = 0; i < candidates.size(); i++) {
            if (i > 0) sb.append(" / ");
            sb.append(candidates.get(i)).append(":").append(port);
        }
        sb.append(")...");
        return sb.toString();
    }

    private enum SessionOutcome {
        CONNECT_FAILED,
        BLOCKED_403,
        UNAUTHORIZED,
        CONNECTED_THEN_CLOSED
    }

    private SessionOutcome runSingleSession(String host, int targetPort, boolean isUsb) {
        Socket socket = null;
        Thread pingThread = null;
        AtomicBoolean sessionAlive = new AtomicBoolean(false);
        boolean receivedAnyConfig = false;
        try {
            socket = new Socket();
            socket.setTcpNoDelay(true);
            int connectTimeout = isUsb ? 750 : 1800;
            socket.connect(new InetSocketAddress(host, targetPort), connectTimeout);
            socket.setSoTimeout(5000);

            BufferedInputStream bis = new BufferedInputStream(socket.getInputStream(), 32768);
            OutputStream out = socket.getOutputStream();

            String wsKey = generateWebSocketKey();
            String expectedAccept = computeAcceptKey(wsKey);

            String upgradeReq =
                "GET / HTTP/1.1\r\n" +
                "Host: " + host + ":" + targetPort + "\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Key: " + wsKey + "\r\n" +
                "Sec-WebSocket-Version: 13\r\n" +
                "Origin: http://localhost\r\n\r\n";
            out.write(upgradeReq.getBytes(StandardCharsets.US_ASCII));
            out.flush();

            String statusLine = readAsciiLine(bis);
            if (statusLine == null) return SessionOutcome.CONNECT_FAILED;
            if (statusLine.contains(" 403 ")) return SessionOutcome.BLOCKED_403;
            if (!statusLine.startsWith("HTTP/1.1 101")) return SessionOutcome.CONNECT_FAILED;

            String serverAccept = null;
            while (true) {
                String line = readAsciiLine(bis);
                if (line == null || line.isEmpty()) break;
                int colon = line.indexOf(':');
                if (colon > 0) {
                    String name = line.substring(0, colon).trim();
                    if ("Sec-WebSocket-Accept".equalsIgnoreCase(name)) {
                        serverAccept = line.substring(colon + 1).trim();
                    }
                }
            }

            if (serverAccept == null || !expectedAccept.equals(serverAccept)) {
                return SessionOutcome.CONNECT_FAILED;
            }

            socket.setSoTimeout(SOCKET_READ_TIMEOUT_MS);
            synchronized (writeLock) {
                activeSocket = socket;
                activeOut = out;
                activeHost = host;
            }
            connected = true;
            sessionAlive.set(true);

            JSONObject hello = new JSONObject();
            hello.put("Method", "CONNECTED");
            hello.put("Client-Id", clientId);
            hello.put("API", 20);
            hello.put("Device-Type", "Android");
            if (!token.isEmpty()) {
                hello.put("Token", token);
            }
            sendText(hello.toString());

            final Socket sessionSocket = socket;
            pingThread = new Thread(() -> {
                while (running.get() && sessionAlive.get() && !sessionSocket.isClosed()) {
                    try {
                        Thread.sleep(HEARTBEAT_INTERVAL_MS);
                        if (sessionAlive.get() && !sessionSocket.isClosed()) {
                            sendFrame(0x9, new byte[0]);
                        }
                    } catch (InterruptedException e) {
                        break;
                    } catch (IOException e) {
                        closeQuietly(sessionSocket);
                        break;
                    }
                }
            }, "MacDeckWsPing");
            pingThread.start();

            boolean initialButtonsRequested = false;
            DataInputStream dis = new DataInputStream(bis);
            ByteArrayOutputStream fragBuffer = null;
            int fragOpcode = -1;

            while (running.get() && !socket.isClosed()) {
                int b1 = dis.read();
                if (b1 < 0) break;
                int b2 = dis.read();
                if (b2 < 0) break;

                boolean fin = (b1 & 0x80) != 0;
                int opcode = b1 & 0x0F;
                boolean masked = (b2 & 0x80) != 0;
                long payloadLen = b2 & 0x7F;

                if (payloadLen == 126) {
                    payloadLen = dis.readUnsignedShort();
                } else if (payloadLen == 127) {
                    payloadLen = dis.readLong();
                }

                if (payloadLen < 0 || payloadLen > MAX_INCOMING_FRAME_BYTES) {
                    break;
                }

                byte[] maskKey = null;
                if (masked) {
                    maskKey = new byte[4];
                    dis.readFully(maskKey);
                }

                byte[] payload = new byte[(int) payloadLen];
                if (payloadLen > 0) {
                    dis.readFully(payload);
                    if (masked && maskKey != null) {
                        for (int i = 0; i < payload.length; i++) {
                            payload[i] ^= maskKey[i & 3];
                        }
                    }
                }

                if (opcode == 0x8) {
                    int closeCode = payload.length >= 2
                        ? ((payload[0] & 0xFF) << 8) | (payload[1] & 0xFF)
                        : 1000;
                    try {
                        sendFrame(0x8, new byte[0]);
                    } catch (IOException ignored) {}
                    if (closeCode == 1008 && !receivedAnyConfig) {
                        return SessionOutcome.UNAUTHORIZED;
                    }
                    break;
                } else if (opcode == 0x9) {
                    sendFrame(0xA, payload);
                    continue;
                } else if (opcode == 0xA) {
                    continue;
                }

                byte[] messageBytes = null;
                int messageOpcode = opcode;
                if (opcode == 0x0) {
                    if (fragBuffer == null) continue;
                    fragBuffer.write(payload);
                    if (fin) {
                        messageBytes = fragBuffer.toByteArray();
                        messageOpcode = fragOpcode;
                        fragBuffer = null;
                        fragOpcode = -1;
                    }
                } else if (!fin) {
                    fragBuffer = new ByteArrayOutputStream(Math.max(payload.length, 4096));
                    fragBuffer.write(payload);
                    fragOpcode = opcode;
                } else {
                    messageBytes = payload;
                }

                if (messageBytes != null && messageOpcode == 0x1) {
                    String text = new String(messageBytes, StandardCharsets.UTF_8);
                    JSONObject msg = new JSONObject(text);
                    String method = msg.optString("Method", "");

                    if ("GET_CONFIG".equals(method)) {
                        if (!receivedAnyConfig) {
                            receivedAnyConfig = true;
                            listener.onStateChanged(
                                isUsb ? ConnectionState.CONNECTED_USB : ConnectionState.CONNECTED_WIFI,
                                isUsb ? "USB Direct" : host,
                                host
                            );
                        }
                        DeckModels.GridConfig cfg = new DeckModels.GridConfig(
                            msg.optInt("Rows", 3),
                            msg.optInt("Columns", 5),
                            msg.optInt("ButtonSpacing", 12),
                            msg.optInt("ButtonRadius", 22),
                            msg.optBoolean("ButtonBackground", true),
                            msg.optString("Theme", "obsidian"),
                            msg.optInt("AmbientTimeoutSec", 300),
                            parseStringArray(msg.optJSONArray("Pages")),
                            msg.optString("CurrentPage", "home"),
                            msg.optString("MachineName", "Mac Deck Studio"),
                            msg.optString("ClientApkVersion", ""),
                            msg.optBoolean("ClientApkAvailable", false)
                        );
                        listener.onConfigReceived(cfg);

                        if (!initialButtonsRequested) {
                            initialButtonsRequested = true;
                            JSONObject reqBtns = new JSONObject();
                            reqBtns.put("Method", "GET_BUTTONS");
                            sendText(reqBtns.toString());
                        }
                    } else if ("GET_BUTTONS".equals(method)) {
                        List<DeckModels.DeckButton> buttons = parseButtons(msg.optJSONArray("Buttons"));
                        List<String> pages = parseStringArray(msg.optJSONArray("Pages"));
                        DeckModels.PagePayload pp = new DeckModels.PagePayload(
                            msg.optString("CurrentPage", "home"),
                            pages,
                            msg.optInt("PageIndex", 0),
                            msg.optInt("TotalPages", pages.size()),
                            buttons
                        );
                        listener.onButtonsReceived(pp);
                    } else if ("VOICE_STATE".equals(method)) {
                        JSONObject ringing = msg.optJSONObject("TimerRinging");
                        DeckModels.VoiceState vs = new DeckModels.VoiceState(
                            msg.optString("State", "off"),
                            msg.optBoolean("Paused", false),
                            msg.optString("Heard", ""),
                            msg.optString("Reply", ""),
                            parseTimers(msg.optJSONArray("Timers")),
                            ringing != null ? ringing.optString("id", null) : null,
                            ringing != null ? ringing.optString("label", "Timer") : null
                        );
                        listener.onVoiceStateReceived(vs);
                    } else if ("AMBIENT_STATE".equals(method)) {
                        DeckModels.AmbientState amb = new DeckModels.AmbientState(
                            msg.optString("Time", ""),
                            msg.optString("Date", ""),
                            msg.optInt("Volume", 50),
                            msg.optBoolean("Muted", false),
                            msg.optBoolean("Playing", false),
                            msg.optString("Track", ""),
                            msg.optString("Artist", ""),
                            msg.optString("Weather", ""),
                            msg.optString("WeatherCity", ""),
                            msg.optString("WeatherTemp", ""),
                            msg.optString("WeatherDesc", ""),
                            msg.optInt("WeatherCode", -1),
                            msg.optInt("WeatherIsDay", -1),
                            msg.optString("WeatherFeelsLike", ""),
                            msg.optString("WeatherHigh", ""),
                            msg.optString("WeatherLow", ""),
                            msg.optInt("CpuPct", 0),
                            msg.optInt("RamPct", 0),
                            msg.optString("FrontApp", ""),
                            parseTimers(msg.optJSONArray("Timers"))
                        );
                        listener.onAmbientStateReceived(amb);
                    } else if ("TOAST".equals(method)) {
                        String toastMsg = msg.optString("Message", "");
                        if (!toastMsg.isEmpty()) {
                            listener.onToastReceived(toastMsg, msg.optBoolean("IsError", false));
                        }
                    } else if ("ENTER_AMBIENT".equals(method)) {
                        listener.onEnterAmbientRequested();
                    }
                }
            }

            return receivedAnyConfig ? SessionOutcome.CONNECTED_THEN_CLOSED : SessionOutcome.CONNECT_FAILED;
        } catch (EOFException ignored) {
            return receivedAnyConfig ? SessionOutcome.CONNECTED_THEN_CLOSED : SessionOutcome.CONNECT_FAILED;
        } catch (Exception ignored) {
            return receivedAnyConfig ? SessionOutcome.CONNECTED_THEN_CLOSED : SessionOutcome.CONNECT_FAILED;
        } finally {
            sessionAlive.set(false);
            connected = false;
            if (pingThread != null) {
                pingThread.interrupt();
            }
            synchronized (writeLock) {
                if (activeSocket == socket) {
                    activeSocket = null;
                    activeOut = null;
                    activeHost = null;
                }
            }
            closeQuietly(socket);
        }
    }

    private static List<String> parseStringArray(JSONArray arr) {
        if (arr == null || arr.length() == 0) return Collections.emptyList();
        List<String> out = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "");
            if (!s.isEmpty()) out.add(s);
        }
        return out;
    }

    private static List<DeckModels.TimerItem> parseTimers(JSONArray arr) {
        if (arr == null || arr.length() == 0) return Collections.emptyList();
        List<DeckModels.TimerItem> out = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            out.add(new DeckModels.TimerItem(
                obj.optString("id", ""),
                obj.optString("label", "Timer"),
                obj.optLong("endsAt", 0L),
                obj.optInt("remainingSec", 0)
            ));
        }
        return out;
    }

    private List<DeckModels.DeckButton> parseButtons(JSONArray arr) {
        if (arr == null) return Collections.emptyList();
        List<DeckModels.DeckButton> out = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject item = arr.optJSONObject(i);
            if (item == null) continue;
            int col = item.optInt("Position_X", -1);
            int row = item.optInt("Position_Y", -1);
            if (row < 0 || col < 0) continue;
            int bgColor = DeckModels.parseColorSafe(item.optString("BackgroundColorHex", "#2B2D42"), 0xFF2B2D42);
            boolean repeatable = item.optBoolean("Repeatable", false);
            String iconB64 = item.isNull("IconBase64") ? null : item.optString("IconBase64", null);
            String iconKey = null;
            Bitmap bmp = null;
            if (iconB64 != null && !iconB64.isEmpty()) {
                iconKey = hashIconKey(iconB64);
                bmp = bitmapCache.get(iconKey);
                if (bmp == null || bmp.isRecycled()) {
                    try {
                        byte[] imgBytes = Base64.decode(iconB64, Base64.DEFAULT);
                        BitmapFactory.Options opts = new BitmapFactory.Options();
                        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                        bmp = BitmapFactory.decodeByteArray(imgBytes, 0, imgBytes.length, opts);
                        if (bmp != null) {
                            bitmapCache.put(iconKey, bmp);
                        }
                    } catch (Throwable ignored) {
                        bmp = null;
                    }
                }
            }
            out.add(new DeckModels.DeckButton(row, col, bgColor, iconKey, bmp, repeatable));
        }
        return out;
    }

    private static String hashIconKey(String b64) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] dig = md.digest(b64.getBytes(StandardCharsets.US_ASCII));
            StringBuilder sb = new StringBuilder(dig.length * 2);
            for (byte b : dig) {
                sb.append(String.format(Locale.US, "%02x", b & 0xFF));
            }
            return sb.toString();
        } catch (Exception e) {
            return b64.length() + "_" + b64.hashCode();
        }
    }

    private void sendText(String text) throws IOException {
        sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    private void sendFrame(int opcode, byte[] payload) throws IOException {
        synchronized (writeLock) {
            OutputStream out = activeOut;
            if (out == null) throw new IOException("Not connected");

            int len = payload.length;
            ByteArrayOutputStream frame = new ByteArrayOutputStream(len + 14);
            frame.write(0x80 | (opcode & 0x0F));

            if (len < 126) {
                frame.write(0x80 | len);
            } else if (len < 65536) {
                frame.write(0x80 | 126);
                frame.write((len >> 8) & 0xFF);
                frame.write(len & 0xFF);
            } else {
                frame.write(0x80 | 127);
                long l = len;
                for (int shift = 56; shift >= 0; shift -= 8) {
                    frame.write((int) ((l >> shift) & 0xFF));
                }
            }

            byte[] mask = new byte[4];
            random.nextBytes(mask);
            frame.write(mask);

            for (int i = 0; i < len; i++) {
                frame.write(payload[i] ^ mask[i & 3]);
            }

            out.write(frame.toByteArray());
            out.flush();
        }
    }

    private String generateWebSocketKey() {
        byte[] nonce = new byte[16];
        random.nextBytes(nonce);
        return Base64.encodeToString(nonce, Base64.NO_WRAP);
    }

    private static String computeAcceptKey(String wsKey) throws Exception {
        MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
        byte[] digest = sha1.digest((wsKey + WS_GUID).getBytes(StandardCharsets.US_ASCII));
        return Base64.encodeToString(digest, Base64.NO_WRAP);
    }

    private static String readAsciiLine(InputStream in) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream(128);
        int b;
        boolean gotAny = false;
        while ((b = in.read()) != -1) {
            gotAny = true;
            if (b == '\n') break;
            if (b != '\r') baos.write(b);
            if (baos.size() > 8192) throw new IOException("Header line too long");
        }
        if (!gotAny) return null;
        return new String(baos.toByteArray(), StandardCharsets.US_ASCII);
    }

    private void closeActiveSocket() {
        Socket s;
        synchronized (writeLock) {
            s = activeSocket;
            activeSocket = null;
            activeOut = null;
            activeHost = null;
        }
        closeQuietly(s);
    }

    private static void closeQuietly(Socket s) {
        if (s != null) {
            try {
                s.close();
            } catch (IOException ignored) {}
        }
    }

    private void sleepInterruptibly(long ms) {
        synchronized (sleepLock) {
            try {
                sleepLock.wait(ms);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
    }

    private void wakeSleep() {
        synchronized (sleepLock) {
            sleepLock.notifyAll();
        }
    }

    public static String getLocalDeviceIp() {
        try {
            String fallback = null;
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName() == null ? "" : nif.getName().toLowerCase(Locale.US);
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (name.startsWith("wlan") || name.startsWith("eth")) {
                            return ip;
                        }
                        if (fallback == null) fallback = ip;
                    }
                }
            }
            return fallback;
        } catch (Exception ignored) {
            return null;
        }
    }

    public static void discoverMac(Context context, int targetPort, DiscoveryCallback callback) {
        new Thread(() -> {
            // 1. Check USB Direct loopback first
            DeckModels.DiscoveredHost usbHost = probePing("127.0.0.1", targetPort, 350);
            if (usbHost != null) {
                callback.onResult(usbHost);
                return;
            }

            // 2. Try Zero-Config Bonjour / mDNS (_macdeck._tcp.) briefly (up to 1.4s)
            DeckModels.DiscoveredHost bonjourHit = discoverViaBonjour(context, targetPort, 1400);
            if (bonjourHit != null) {
                callback.onResult(bonjourHit);
                return;
            }

            // 3. Fallback: 32-thread concurrent /ping scan across the Wi-Fi subnet
            String localIp = getLocalDeviceIp();
            if (localIp == null || localIp.indexOf('.') < 0) {
                callback.onResult(null);
                return;
            }
            int lastDot = localIp.lastIndexOf('.');
            String prefix = localIp.substring(0, lastDot + 1);

            ExecutorService pool = Executors.newFixedThreadPool(32);
            AtomicReference<DeckModels.DiscoveredHost> found = new AtomicReference<>(null);
            CountDownLatch latch = new CountDownLatch(254);

            for (int i = 1; i <= 254; i++) {
                final String candidateIp = prefix + i;
                pool.execute(() -> {
                    try {
                        if (found.get() != null || candidateIp.equals(localIp)) return;
                        DeckModels.DiscoveredHost hit = probePing(candidateIp, targetPort, 380);
                        if (hit != null) {
                            found.compareAndSet(null, hit);
                        }
                    } finally {
                        latch.countDown();
                    }
                });
            }

            try {
                latch.await();
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            } finally {
                pool.shutdownNow();
            }

            callback.onResult(found.get());
        }, "MacDeckDiscover").start();
    }

    private static DeckModels.DiscoveredHost discoverViaBonjour(Context context, int fallbackPort, long timeoutMs) {
        if (context == null) return null;
        NsdManager nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        if (nsd == null) return null;

        AtomicReference<DeckModels.DiscoveredHost> result = new AtomicReference<>(null);
        CountDownLatch latch = new CountDownLatch(1);
        AtomicBoolean resolving = new AtomicBoolean(false);

        NsdManager.DiscoveryListener discoveryListener = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String regType) {}

            @Override
            public void onServiceFound(NsdServiceInfo service) {
                if (result.get() != null || !resolving.compareAndSet(false, true)) return;
                nsd.resolveService(service, new NsdManager.ResolveListener() {
                    @Override
                    public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {
                        resolving.set(false);
                    }

                    @Override
                    public void onServiceResolved(NsdServiceInfo resolved) {
                        InetAddress hostAddr = resolved.getHost();
                        int p = resolved.getPort() > 0 ? resolved.getPort() : fallbackPort;
                        if (hostAddr != null) {
                            String ip = hostAddr.getHostAddress();
                            DeckModels.DiscoveredHost hit = probePing(ip, p, 800);
                            if (hit != null) {
                                result.compareAndSet(null, hit);
                                latch.countDown();
                                return;
                            }
                            result.compareAndSet(null, new DeckModels.DiscoveredHost(ip, resolved.getServiceName(), false));
                            latch.countDown();
                        } else {
                            resolving.set(false);
                        }
                    }
                });
            }

            @Override
            public void onServiceLost(NsdServiceInfo service) {}

            @Override
            public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                latch.countDown();
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
        };

        try {
            nsd.discoverServices(BONJOUR_SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
            latch.await(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS);
        } catch (Exception ignored) {
            // Fall back to subnet scan
        } finally {
            try {
                nsd.stopServiceDiscovery(discoveryListener);
            } catch (Exception ignored) {}
        }
        return result.get();
    }

    public static void downloadClientApk(Context context, String host, int targetPort, ApkDownloadCallback callback) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("http://" + host + ":" + targetPort + "/update/client.apk");
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(15000);
                conn.setRequestMethod("GET");
                int code = conn.getResponseCode();
                if (code != 200) {
                    callback.onComplete(null, "Server returned HTTP " + code);
                    return;
                }
                File outFile = new File(context.getCacheDir(), "update.apk");
                try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(outFile)) {
                    byte[] buf = new byte[8192];
                    int n;
                    int total = 0;
                    while ((n = in.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                        total += n;
                        if (total > 20 * 1024 * 1024) {
                            throw new IOException("APK too large");
                        }
                    }
                }
                callback.onComplete(outFile, null);
            } catch (Exception e) {
                callback.onComplete(null, e.getMessage() != null ? e.getMessage() : "Download failed");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "MacDeckOtaDownload").start();
    }

    private static DeckModels.DiscoveredHost probePing(String ip, int targetPort, int timeoutMs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://" + ip + ":" + targetPort + "/ping");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestMethod("GET");
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            if (code == 200) {
                String body = readStreamShort(conn.getInputStream());
                JSONObject json = new JSONObject(body);
                if (json.has("machineName")) {
                    return new DeckModels.DiscoveredHost(ip, json.optString("machineName", "Mac Deck Studio"), false);
                }
            } else if (code == 403) {
                String body = readStreamShort(conn.getErrorStream());
                if (body != null && body.contains("\"forbidden\"")) {
                    return new DeckModels.DiscoveredHost(ip, "Mac Deck Studio (Allowlist blocked)", true);
                }
            }
        } catch (Exception ignored) {
            // Not reachable or not Mac Deck Studio
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private static String readStreamShort(InputStream in) {
        if (in == null) return "";
        try {
            byte[] buf = new byte[512];
            int n = in.read(buf);
            if (n <= 0) return "";
            return new String(buf, 0, n, StandardCharsets.UTF_8);
        } catch (IOException ignored) {
            return "";
        } finally {
            try {
                in.close();
            } catch (IOException ignored) {}
        }
    }
}
