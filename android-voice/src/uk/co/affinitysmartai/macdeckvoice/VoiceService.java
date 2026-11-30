package uk.co.affinitysmartai.macdeckvoice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public class VoiceService extends Service {
    public static final String PREFS = "mac_deck_voice_prefs";
    public static final String KEY_HOST = "mac_host";
    public static final String KEY_PORT = "voice_port";
    public static final String DEFAULT_HOST = "192.168.0.229";
    public static final int DEFAULT_PORT = 8192;

    private static final String CHANNEL_ID = "mac_deck_voice_channel";
    private static final int NOTIF_ID = 1601;

    private static final byte MSG_PCM = 0x01;
    private static final byte MSG_HELLO = 0x03;
    private static final byte MSG_PLAY_AUDIO = 0x10;
    private static final byte MSG_PLAY_CHIME = 0x11;

    public static volatile String currentStatus = "Starting...";

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicBoolean playingReply = new AtomicBoolean(false);
    private Thread workerThread;
    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MacDeckVoice::AudioLock");
            wakeLock.acquire();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(NOTIF_ID, buildNotification("Connecting to Mac Deck Studio..."));
        if (running.compareAndSet(false, true)) {
            workerThread = new Thread(this::runLoop, "MacDeckVoiceLoop");
            workerThread.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running.set(false);
        if (workerThread != null) {
            workerThread.interrupt();
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        currentStatus = "Stopped";
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Mac Deck Voice Satellite",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return b
            .setContentTitle("Mac Deck Voice")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(pi)
            .setOngoing(true)
            .build();
    }

    private void updateStatus(String status) {
        currentStatus = status;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIF_ID, buildNotification(status));
        }
    }

    private Socket connectBestHost() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String lanHost = sp.getString(KEY_HOST, DEFAULT_HOST);
        int port = sp.getInt(KEY_PORT, DEFAULT_PORT);
        String[] hosts = (lanHost != null && !lanHost.isEmpty() && !lanHost.equals("127.0.0.1"))
            ? new String[] { "127.0.0.1", lanHost }
            : new String[] { "127.0.0.1" };

        for (String h : hosts) {
            if (!running.get()) return null;
            try {
                Socket s = new Socket();
                s.setTcpNoDelay(true);
                s.connect(new InetSocketAddress(h, port), 1800);
                updateStatus("Connected via " + (h.equals("127.0.0.1") ? "USB Direct" : h));
                return s;
            } catch (Exception ignored) {
                // Try next host
            }
        }
        return null;
    }

    private void runLoop() {
        while (running.get()) {
            Socket sock = connectBestHost();
            if (sock == null) {
                updateStatus("Waiting for Mac Deck Studio...");
                try {
                    Thread.sleep(2500);
                } catch (InterruptedException ignored) {
                    break;
                }
                continue;
            }

            AudioRecord recorder = null;
            Thread readerThread = null;
            try {
                DataOutputStream out = new DataOutputStream(sock.getOutputStream());
                DataInputStream in = new DataInputStream(new BufferedInputStream(sock.getInputStream()));

                // Send Hello frame identifying the Echo Show 5
                byte[] hello = (Build.MODEL + " (Echo Show 5)").getBytes(StandardCharsets.UTF_8);
                synchronized (out) {
                    out.writeByte(MSG_HELLO);
                    out.writeInt(hello.length);
                    out.write(hello);
                    out.flush();
                }

                // Reader thread receives spoken replies & chimes from Mac Deck Studio
                readerThread = new Thread(() -> {
                    try {
                        while (running.get() && !sock.isClosed()) {
                            byte msgType = in.readByte();
                            int len = in.readInt();
                            if (len < 0 || len > 8 * 1024 * 1024) break;
                            byte[] payload = new byte[len];
                            if (len > 0) {
                                in.readFully(payload);
                            }
                            if (msgType == MSG_PLAY_CHIME) {
                                playWakeChime();
                            } else if (msgType == MSG_PLAY_AUDIO && len > 0) {
                                playReplyAudio(payload);
                            }
                        }
                    } catch (Exception ignored) {
                        // Connection closed
                    }
                }, "MacDeckVoiceReader");
                readerThread.start();

                int sampleRate = 16000;
                int minBuf = AudioRecord.getMinBufferSize(
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                );
                int bufSize = Math.max(minBuf * 2, 6400);
                recorder = new AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufSize
                );

                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    updateStatus("Mic init failed — check permission");
                    Thread.sleep(4000);
                    continue;
                }

                recorder.startRecording();
                byte[] pcmChunk = new byte[3200]; // 100ms @ 16kHz 16-bit mono

                while (running.get() && !sock.isClosed()) {
                    int n = recorder.read(pcmChunk, 0, pcmChunk.length);
                    if (n <= 0) continue;
                    if (playingReply.get()) continue;
                    synchronized (out) {
                        out.writeByte(MSG_PCM);
                        out.writeInt(n);
                        out.write(pcmChunk, 0, n);
                        out.flush();
                    }
                }
            } catch (Exception ignored) {
                // Reconnect on error
            } finally {
                try { if (recorder != null) { recorder.stop(); recorder.release(); } } catch (Exception ignored) {}
                try { sock.close(); } catch (Exception ignored) {}
                if (readerThread != null) readerThread.interrupt();
            }

            try {
                Thread.sleep(1500);
            } catch (InterruptedException ignored) {
                break;
            }
        }
    }

    private void playWakeChime() {
        playingReply.set(true);
        AudioTrack track = null;
        try {
            int sr = 24000;
            int totalSamples = (int) (sr * 0.18);
            short[] samples = new short[totalSamples];
            for (int i = 0; i < totalSamples; i++) {
                double t = (double) i / sr;
                double freq = (t < 0.085) ? 587.33 : 880.0; // Clean warm D5 -> A5 chime
                double localT = (t < 0.085) ? t : (t - 0.085);
                double dur = (t < 0.085) ? 0.085 : 0.095;
                double env = Math.sin(Math.PI * Math.min(1.0, localT / dur));
                samples[i] = (short) (Math.sin(2.0 * Math.PI * freq * t) * env * 11000.0);
            }
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            AudioFormat fmt = new AudioFormat.Builder()
                .setSampleRate(sr)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build();
            track = new AudioTrack(attrs, fmt, samples.length * 2, AudioTrack.MODE_STATIC, AudioManager.AUDIO_SESSION_ID_GENERATE);
            track.write(samples, 0, samples.length);
            track.play();
            Thread.sleep(240);
        } catch (Exception ignored) {
            // Ignore audio error
        } finally {
            try { if (track != null) { track.stop(); track.release(); } } catch (Exception ignored) {}
            playingReply.set(false);
        }
    }

    private void playReplyAudio(byte[] audioBytes) {
        playingReply.set(true);
        MediaPlayer mp = null;
        File tmp = new File(getCacheDir(), "reply_audio.bin");
        try {
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(audioBytes);
            }
            mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build());
            mp.setDataSource(tmp.getAbsolutePath());
            mp.prepare();

            final Object doneLock = new Object();
            final AtomicBoolean finished = new AtomicBoolean(false);
            mp.setOnCompletionListener(player -> {
                synchronized (doneLock) {
                    finished.set(true);
                    doneLock.notifyAll();
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                synchronized (doneLock) {
                    finished.set(true);
                    doneLock.notifyAll();
                }
                return true;
            });
            mp.start();
            synchronized (doneLock) {
                if (!finished.get()) {
                    doneLock.wait(20000);
                }
            }
            Thread.sleep(280);
        } catch (Exception ignored) {
            // Ignore playback failure
        } finally {
            try { if (mp != null) { mp.release(); } } catch (Exception ignored) {}
            playingReply.set(false);
        }
    }
}
