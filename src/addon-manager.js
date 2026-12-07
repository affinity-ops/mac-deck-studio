"use strict";

const fs = require("fs");
const path = require("path");
const { ObsWebSocketClient } = require("./obs-client");
const { HomeAssistantClient, validateHaBaseUrl } = require("./home-assistant-client");
const { sendOscMessage, parseOscArgString } = require("./osc-sender");
const { clickAppMenu, runWindowAction, listAudioDevices, setAudioDevice, CaffeineController } = require("./mac-tricks");
const { StudioLightsClient, isPrivateLanHost } = require("./studio-lights-client");
const { CoreMidiController } = require("./midi-sender");
const { PomodoroEngine } = require("./pomodoro-engine");
const { PackCatalogService } = require("./pack-catalog");

const ADDON_ID_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/;
const ACTION_ID_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const SYMBOL_RE = /^[a-zA-Z0-9._-]{1,64}$/;

/**
 * First-party built-in Addons & Third-Party Packs.
 * Covers Adobe Creative Cloud (Photoshop, Premiere Pro/AE, Illustrator, Lightroom),
 * OBS Studio WebSocket v5, Home Assistant, macOS Pro Window/Audio/Menu Tricks,
 * Video Meetings (Zoom/Teams/Discord/Slack), and OSC Audio/Stage control.
 */
const BUILTIN_ADDONS = [
  {
    id: "adobe-photoshop",
    name: "Adobe Photoshop Pro",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Creative",
    color: "#001E36",
    accent: "#31A8FF",
    symbol: "paintbrush.fill",
    builtIn: true,
    description: "15 one-tap Photoshop shortcuts + macOS Menu Bar triggers (Content-Aware Fill, Camera Raw, Export As) with Smart Deck auto-switch.",
    autoSwitchApps: ["Adobe Photoshop", "Adobe Photoshop 2024", "Adobe Photoshop 2025", "Adobe Photoshop 2026"],
    pageName: "photoshop",
    actions: [
      { id: "new_layer", label: "New Layer", color: "#001E36", symbol: "plus.square.fill", driver: "hotkey", key: "n", modifiers: ["command", "shift"] },
      { id: "merge_visible", label: "Stamp Layer", color: "#0B3B60", symbol: "square.stack.3d.up.fill", driver: "hotkey", key: "e", modifiers: ["command", "shift", "option"] },
      { id: "free_transform", label: "Transform", color: "#0A84FF", symbol: "rectangle.3.group.fill", driver: "hotkey", key: "t", modifiers: ["command"] },
      { id: "deselect", label: "Deselect", color: "#1E293B", symbol: "xmark.circle.fill", driver: "hotkey", key: "d", modifiers: ["command"] },
      { id: "invert_sel", label: "Invert Sel", color: "#1E293B", symbol: "arrow.uturn.backward", driver: "hotkey", key: "i", modifiers: ["command", "shift"] },
      { id: "brush_down", label: "Brush -", color: "#334155", symbol: "minus.circle.fill", driver: "hotkey", key: "[", modifiers: [] },
      { id: "brush_up", label: "Brush +", color: "#334155", symbol: "plus.circle.fill", driver: "hotkey", key: "]", modifiers: [] },
      { id: "camera_raw", label: "Camera Raw", color: "#7C3AED", symbol: "camera.fill", driver: "hotkey", key: "a", modifiers: ["command", "shift"] },
      { id: "export_as", label: "Export As", color: "#16A34A", symbol: "paperplane.fill", driver: "hotkey", key: "w", modifiers: ["command", "shift", "option"] },
      { id: "fit_screen", label: "Fit Screen", color: "#0284C7", symbol: "magnifyingglass", driver: "hotkey", key: "0", modifiers: ["command"] },
      { id: "zoom_100", label: "Zoom 100%", color: "#0284C7", symbol: "magnifyingglass", driver: "hotkey", key: "1", modifiers: ["command"] },
      { id: "undo", label: "Undo", color: "#475569", symbol: "arrow.uturn.backward", driver: "hotkey", key: "z", modifiers: ["command"] },
      { id: "content_aware", label: "Content Fill", color: "#4F46E5", symbol: "wand.and.stars", driver: "menu_click", appName: "Adobe Photoshop", menuPath: ["Edit", "Content-Aware Fill..."] },
      { id: "flatten_img", label: "Flatten Img", color: "#B91C1C", symbol: "square.stack.3d.up.fill", driver: "menu_click", appName: "Adobe Photoshop", menuPath: ["Layer", "Flatten Image"] }
    ]
  },
  {
    id: "adobe-premiere",
    name: "Adobe Premiere & AE",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Creative",
    color: "#3B0764",
    accent: "#9999FF",
    symbol: "film.fill",
    builtIn: true,
    description: "Timeline editing deck for Premiere Pro & After Effects: Razor Cut, Ripple Delete, Mark In/Out, Markers, Export Media, Nest Sequence.",
    autoSwitchApps: ["Adobe Premiere Pro", "Adobe Premiere Pro 2024", "Adobe Premiere Pro 2025", "Adobe After Effects"],
    pageName: "premiere",
    actions: [
      { id: "play_stop", label: "Play / Stop", color: "#16A34A", symbol: "playpause.fill", driver: "hotkey", key: "space", modifiers: [] },
      { id: "razor_cut", label: "Add Edit", color: "#DC2626", symbol: "scissors", driver: "hotkey", key: "k", modifiers: ["command"] },
      { id: "ripple_del", label: "Ripple Del", color: "#B91C1C", symbol: "xmark.circle.fill", driver: "hotkey", key: "delete", modifiers: ["shift"] },
      { id: "mark_in", label: "Mark In", color: "#7C3AED", symbol: "backward.fill", driver: "hotkey", key: "i", modifiers: [] },
      { id: "mark_out", label: "Mark Out", color: "#7C3AED", symbol: "forward.fill", driver: "hotkey", key: "o", modifiers: [] },
      { id: "add_marker", label: "Marker", color: "#D97706", symbol: "sparkles", driver: "hotkey", key: "m", modifiers: [] },
      { id: "zoom_out", label: "Zoom Out", color: "#334155", symbol: "minus.circle.fill", driver: "hotkey", key: "-", modifiers: [] },
      { id: "zoom_in", label: "Zoom In", color: "#334155", symbol: "plus.circle.fill", driver: "hotkey", key: "=", modifiers: [] },
      { id: "export_media", label: "Export Media", color: "#0A84FF", symbol: "paperplane.fill", driver: "hotkey", key: "m", modifiers: ["command"] },
      { id: "render_in_out", label: "Render In-Out", color: "#0F766E", symbol: "bolt.fill", driver: "menu_click", appName: "Adobe Premiere Pro", menuPath: ["Sequence", "Render In to Out"] },
      { id: "nest_seq", label: "Nest Clips", color: "#4F46E5", symbol: "square.stack.3d.up.fill", driver: "menu_click", appName: "Adobe Premiere Pro", menuPath: ["Clip", "Nest..."] },
      { id: "save_proj", label: "Save Project", color: "#1E293B", symbol: "doc.on.doc.fill", driver: "hotkey", key: "s", modifiers: ["command"] },
      { id: "undo", label: "Undo", color: "#475569", symbol: "arrow.uturn.backward", driver: "hotkey", key: "z", modifiers: ["command"] }
    ]
  },
  {
    id: "adobe-illustrator",
    name: "Adobe Illustrator",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Creative",
    color: "#330000",
    accent: "#FF9A00",
    symbol: "paintbrush.fill",
    builtIn: true,
    description: "Vector workflow pack: Create Outlines, Expand Appearance, Group/Ungroup, Outline View, Export for Screens, Artboard Fit.",
    autoSwitchApps: ["Adobe Illustrator", "Adobe Illustrator 2024", "Adobe Illustrator 2025"],
    pageName: "illustrator",
    actions: [
      { id: "outlines", label: "Outlines", color: "#C2410C", symbol: "text.quote", driver: "hotkey", key: "o", modifiers: ["command", "shift"] },
      { id: "group", label: "Group", color: "#0A84FF", symbol: "rectangle.3.group.fill", driver: "hotkey", key: "g", modifiers: ["command"] },
      { id: "ungroup", label: "Ungroup", color: "#334155", symbol: "rectangle.3.group.fill", driver: "hotkey", key: "g", modifiers: ["command", "shift"] },
      { id: "bring_front", label: "To Front", color: "#0F766E", symbol: "arrow.up.circle.fill", driver: "hotkey", key: "]", modifiers: ["command", "shift"] },
      { id: "send_back", label: "To Back", color: "#0F766E", symbol: "arrow.down.circle.fill", driver: "hotkey", key: "[", modifiers: ["command", "shift"] },
      { id: "outline_view", label: "Wireframe", color: "#7C3AED", symbol: "eye.fill", driver: "hotkey", key: "y", modifiers: ["command"] },
      { id: "export_screens", label: "Export Scr", color: "#16A34A", symbol: "paperplane.fill", driver: "hotkey", key: "e", modifiers: ["command", "option"] },
      { id: "expand_app", label: "Expand App", color: "#D97706", symbol: "wand.and.stars", driver: "menu_click", appName: "Adobe Illustrator", menuPath: ["Object", "Expand Appearance"] },
      { id: "fit_artboard", label: "Fit Artboard", color: "#0284C7", symbol: "magnifyingglass", driver: "hotkey", key: "0", modifiers: ["command"] },
      { id: "pen_tool", label: "Pen Tool", color: "#1E293B", symbol: "paintbrush.fill", driver: "hotkey", key: "p", modifiers: [] },
      { id: "eyedropper", label: "Eyedropper", color: "#4F46E5", symbol: "eyedropper", driver: "hotkey", key: "i", modifiers: [] },
      { id: "undo", label: "Undo", color: "#475569", symbol: "arrow.uturn.backward", driver: "hotkey", key: "z", modifiers: ["command"] }
    ]
  },
  {
    id: "adobe-lightroom",
    name: "Adobe Lightroom Classic",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Creative",
    color: "#001E36",
    accent: "#31A8FF",
    symbol: "camera.fill",
    builtIn: true,
    description: "Rapid culling & grading pad: Pick/Reject flags, 5-Star rating, Develop/Library switch, Before/After, Auto Tone, Copy/Paste Edits, Export.",
    autoSwitchApps: ["Adobe Lightroom Classic", "Adobe Lightroom"],
    pageName: "lightroom",
    actions: [
      { id: "flag_pick", label: "Pick Flag", color: "#16A34A", symbol: "checkmark.circle.fill", driver: "hotkey", key: "p", modifiers: [] },
      { id: "flag_reject", label: "Reject", color: "#DC2626", symbol: "xmark.circle.fill", driver: "hotkey", key: "x", modifiers: [] },
      { id: "rate_5", label: "5 Stars", color: "#D97706", symbol: "star.fill", driver: "hotkey", key: "5", modifiers: [] },
      { id: "develop", label: "Develop", color: "#0A84FF", symbol: "slider.horizontal.3", driver: "hotkey", key: "d", modifiers: [] },
      { id: "library", label: "Library", color: "#334155", symbol: "square.grid.2x2.fill", driver: "hotkey", key: "g", modifiers: [] },
      { id: "before_after", label: "Before/After", color: "#7C3AED", symbol: "rectangle.3.group.fill", driver: "hotkey", key: "\\", modifiers: [] },
      { id: "auto_tone", label: "Auto Tone", color: "#0F766E", symbol: "wand.and.stars", driver: "hotkey", key: "u", modifiers: ["command"] },
      { id: "crop", label: "Crop Tool", color: "#0284C7", symbol: "crop", driver: "hotkey", key: "r", modifiers: [] },
      { id: "copy_dev", label: "Copy Edits", color: "#1E293B", symbol: "doc.on.doc.fill", driver: "hotkey", key: "c", modifiers: ["command", "shift"] },
      { id: "paste_dev", label: "Paste Edits", color: "#1E293B", symbol: "doc.on.clipboard.fill", driver: "hotkey", key: "v", modifiers: ["command", "shift"] },
      { id: "export", label: "Export", color: "#16A34A", symbol: "paperplane.fill", driver: "hotkey", key: "e", modifiers: ["command", "shift"] },
      { id: "undo", label: "Undo", color: "#475569", symbol: "arrow.uturn.backward", driver: "hotkey", key: "z", modifiers: ["command"] }
    ]
  },
  {
    id: "obs-studio",
    name: "OBS Studio (WebSocket v5)",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Broadcast",
    color: "#1E293B",
    accent: "#38BDF8",
    symbol: "video.fill",
    builtIn: true,
    configurable: true,
    description: "Native zero-dependency OBS WebSocket v5 control: switch scenes, start/stop stream & recording, mute audio sources, save replay buffer, plus live OBS Status tile.",
    autoSwitchApps: ["OBS", "OBS Studio"],
    pageName: "obs",
    actions: [
      { id: "toggle_record", label: "OBS Record", color: "#DC2626", symbol: "record.circle.fill", driver: "obs_toggle_record" },
      { id: "toggle_stream", label: "OBS Stream", color: "#7C3AED", symbol: "antenna.radiowaves.left.and.right", driver: "obs_toggle_stream", confirmDefault: true },
      { id: "set_scene", label: "OBS Scene", color: "#0A84FF", symbol: "video.fill", driver: "obs_set_scene", paramFields: [{ key: "sceneName", label: "Scene Name", placeholder: "Main Camera" }] },
      { id: "toggle_mute", label: "OBS Mute Src", color: "#D97706", symbol: "mic.slash.fill", driver: "obs_toggle_mute", paramFields: [{ key: "inputName", label: "Audio Input Name", placeholder: "Mic/Aux" }] },
      { id: "save_replay", label: "Save Replay", color: "#16A34A", symbol: "bolt.fill", driver: "obs_save_replay" },
      { id: "studio_mode", label: "Studio Mode", color: "#334155", symbol: "rectangle.3.group.fill", driver: "obs_studio_mode" }
    ]
  },
  {
    id: "home-assistant",
    name: "Home Assistant",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Smart Home",
    color: "#0284C7",
    accent: "#38BDF8",
    symbol: "house.fill",
    builtIn: true,
    configurable: true,
    description: "Direct Home Assistant REST control: toggle lights, switches, scenes, scripts, and monitor live entity states right on your Echo Show 5 or iPad.",
    autoSwitchApps: [],
    pageName: "smarthome",
    actions: [
      { id: "toggle", label: "HA Toggle", color: "#0284C7", symbol: "lightbulb.fill", driver: "ha_service", defaultParams: { domain: "homeassistant", service: "toggle" }, paramFields: [{ key: "entityId", label: "Entity ID", placeholder: "light.desk_lamp" }] },
      { id: "turn_on", label: "HA Turn On", color: "#16A34A", symbol: "bolt.fill", driver: "ha_service", defaultParams: { domain: "homeassistant", service: "turn_on" }, paramFields: [{ key: "entityId", label: "Entity ID", placeholder: "light.desk_lamp" }] },
      { id: "turn_off", label: "HA Turn Off", color: "#334155", symbol: "moon.fill", driver: "ha_service", defaultParams: { domain: "homeassistant", service: "turn_off" }, paramFields: [{ key: "entityId", label: "Entity ID", placeholder: "light.desk_lamp" }] },
      { id: "activate_scene", label: "HA Scene", color: "#7C3AED", symbol: "sparkles", driver: "ha_service", defaultParams: { domain: "scene", service: "turn_on" }, paramFields: [{ key: "entityId", label: "Scene Entity ID", placeholder: "scene.studio_focus" }] }
    ]
  },
  {
    id: "mac-pro-tricks",
    name: "macOS Pro Tricks",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "macOS Power",
    color: "#0F766E",
    accent: "#34D399",
    symbol: "macwindow",
    builtIn: true,
    description: "BetterTouchTool-style window snapping, Caffeine keep-awake toggle, Audio Output Switcher, and Universal macOS App Menu Bar Clicker.",
    autoSwitchApps: [],
    pageName: "mactricks",
    actions: [
      { id: "win_left", label: "Snap Left", color: "#0F766E", symbol: "rectangle.lefthalf.filled", driver: "window_snap", mode: "left" },
      { id: "win_right", label: "Snap Right", color: "#0F766E", symbol: "rectangle.righthalf.filled", driver: "window_snap", mode: "right" },
      { id: "win_max", label: "Maximize", color: "#0A84FF", symbol: "macwindow", driver: "window_snap", mode: "maximize" },
      { id: "win_center", label: "Center Win", color: "#4F46E5", symbol: "rectangle.center.inset.filled", driver: "window_snap", mode: "center" },
      { id: "win_top", label: "Snap Top", color: "#334155", symbol: "rectangle.tophalf.filled", driver: "window_snap", mode: "top" },
      { id: "win_bottom", label: "Snap Bottom", color: "#334155", symbol: "rectangle.bottomhalf.filled", driver: "window_snap", mode: "bottom" },
      { id: "win_next_disp", label: "Next Display", color: "#7C3AED", symbol: "display.2", driver: "window_snap", mode: "next_display" },
      { id: "caffeine_toggle", label: "Caffeine", color: "#D97706", symbol: "cup.and.saucer.fill", driver: "caffeine_toggle" },
      { id: "audio_output", label: "Audio Output", color: "#0284C7", symbol: "speaker.wave.3.fill", driver: "audio_device", paramFields: [{ key: "deviceName", label: "Output Device Name", placeholder: "MacBook Pro Speakers" }] },
      { id: "menu_click", label: "App Menu Click", color: "#1E293B", symbol: "menubar.rectangle", driver: "menu_click", paramFields: [{ key: "appName", label: "App Name (blank = active)", placeholder: "Adobe Photoshop" }, { key: "menuPathText", label: "Menu Path (use >)", placeholder: "File > Export > Export As..." }] }
    ]
  },
  {
    id: "comms-meetings",
    name: "Meetings & Comms",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Productivity",
    color: "#2563EB",
    accent: "#60A5FA",
    symbol: "video.fill",
    builtIn: true,
    description: "One-tap meeting controls for Zoom, Microsoft Teams, Discord, and Slack — auto-switches when you join a call.",
    autoSwitchApps: ["zoom.us", "Microsoft Teams", "Discord", "Slack"],
    pageName: "meetings",
    actions: [
      { id: "zoom_mute", label: "Zoom Mute", color: "#2563EB", symbol: "mic.slash.fill", driver: "hotkey", key: "a", modifiers: ["command", "shift"] },
      { id: "zoom_video", label: "Zoom Video", color: "#2563EB", symbol: "video.fill", driver: "hotkey", key: "v", modifiers: ["command", "shift"] },
      { id: "zoom_share", label: "Zoom Share", color: "#0A84FF", symbol: "rectangle.3.group.fill", driver: "hotkey", key: "s", modifiers: ["command", "shift"] },
      { id: "zoom_hand", label: "Raise Hand", color: "#D97706", symbol: "hand.raised.fill", driver: "hotkey", key: "y", modifiers: ["option"] },
      { id: "teams_mute", label: "Teams Mute", color: "#4F46E5", symbol: "mic.slash.fill", driver: "hotkey", key: "m", modifiers: ["command", "shift"] },
      { id: "teams_video", label: "Teams Video", color: "#4F46E5", symbol: "video.fill", driver: "hotkey", key: "o", modifiers: ["command", "shift"] },
      { id: "discord_mute", label: "Discord Mute", color: "#5865F2", symbol: "mic.slash.fill", driver: "hotkey", key: "m", modifiers: ["command", "shift"] },
      { id: "discord_deafen", label: "Deafen", color: "#5865F2", symbol: "speaker.slash.fill", driver: "hotkey", key: "d", modifiers: ["command", "shift"] },
      { id: "slack_huddle", label: "Slack Huddle", color: "#0F766E", symbol: "headphones", driver: "hotkey", key: "h", modifiers: ["command", "shift"] }
    ]
  },
  {
    id: "osc-audio",
    name: "OSC Audio & Stage",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Pro Audio",
    color: "#7C3AED",
    accent: "#C084FC",
    symbol: "waveform",
    builtIn: true,
    description: "Zero-dependency OSC UDP sender for Ableton Live, Logic Pro, TouchDesigner, Resolume, QLab, and Behringer X32/XR18 digital mixers.",
    autoSwitchApps: ["Ableton Live", "Logic Pro", "QLab", "Resolume Arena"],
    pageName: "osc",
    actions: [
      {
        id: "send_osc",
        label: "Send OSC",
        color: "#7C3AED",
        symbol: "waveform",
        driver: "osc_send",
        paramFields: [
          { key: "host", label: "Host (LAN / 127.0.0.1)", placeholder: "127.0.0.1" },
          { key: "port", label: "UDP Port", placeholder: "8000" },
          { key: "address", label: "OSC Address", placeholder: "/live/song/start_playing" },
          { key: "argsText", label: "Args (comma-sep)", placeholder: "1" }
        ]
      }
    ]
  },
  {
    id: "studio-lights",
    name: "Studio Lighting (Elgato / WLED / Hue)",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Studio Hardware",
    color: "#D97706",
    accent: "#FBBF24",
    symbol: "lightbulb.fill",
    builtIn: true,
    configurable: true,
    description: "Direct LAN control for Elgato Key Light, WLED LED strips, and Philips Hue bridges — zero Home Assistant required.",
    autoSwitchApps: [],
    pageName: "lights",
    actions: [
      { id: "elgato_toggle", label: "Key Light", color: "#D97706", symbol: "lightbulb.fill", driver: "elgato_toggle" },
      { id: "elgato_onair", label: "On Air 85%", color: "#0A84FF", symbol: "video.fill", driver: "elgato_set", on: true, brightness: 85, kelvin: 5200 },
      { id: "elgato_warm", label: "Warm 3200K", color: "#E86F00", symbol: "sun.max.fill", driver: "elgato_set", on: true, brightness: 45, kelvin: 3200 },
      { id: "elgato_off", label: "Key Off", color: "#334155", symbol: "moon.fill", driver: "elgato_set", on: false },
      { id: "wled_toggle", label: "WLED Strip", color: "#7C3AED", symbol: "sparkles", driver: "wled_toggle" },
      { id: "wled_preset", label: "WLED Preset", color: "#4F46E5", symbol: "bolt.fill", driver: "wled_set", paramFields: [{ key: "preset", label: "Preset # (1-250)", placeholder: "1" }] },
      { id: "wled_color", label: "WLED Color", color: "#0F766E", symbol: "paintbrush.fill", driver: "wled_set", paramFields: [{ key: "hexColor", label: "Hex Color", placeholder: "#0A84FF" }] },
      { id: "hue_toggle", label: "Hue Light", color: "#0284C7", symbol: "lightbulb.fill", driver: "hue_light", paramFields: [{ key: "lightId", label: "Hue Light ID", placeholder: "1" }] }
    ]
  },
  {
    id: "core-midi",
    name: "CoreMIDI Virtual Controller",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Pro Audio",
    color: "#5B4CE2",
    accent: "#A78BFA",
    symbol: "pianokeys",
    builtIn: true,
    description: "Native macOS CoreMIDI virtual port ('Mac Deck Studio') sending MIDI CC, Notes & Program Changes to Logic Pro, Ableton, Lightroom MIDI2LR, and DaVinci.",
    autoSwitchApps: ["Logic Pro", "Ableton Live", "Adobe Lightroom Classic"],
    pageName: "midi",
    actions: [
      { id: "send_cc", label: "MIDI CC", color: "#5B4CE2", symbol: "slider.horizontal.3", driver: "midi_cc", paramFields: [{ key: "channel", label: "Channel (1-16)", placeholder: "1" }, { key: "cc", label: "CC # (0-127)", placeholder: "1" }, { key: "value", label: "Value (0-127)", placeholder: "127" }] },
      { id: "send_note", label: "MIDI Note", color: "#7C3AED", symbol: "music.note", driver: "midi_note", paramFields: [{ key: "channel", label: "Channel (1-16)", placeholder: "1" }, { key: "note", label: "Note # (0-127)", placeholder: "60" }, { key: "velocity", label: "Velocity (1-127)", placeholder: "100" }] },
      { id: "send_program", label: "MIDI Program", color: "#0F766E", symbol: "sparkles", driver: "midi_program", paramFields: [{ key: "channel", label: "Channel (1-16)", placeholder: "1" }, { key: "program", label: "Program (0-127)", placeholder: "0" }] }
    ]
  },
  {
    id: "pomodoro-focus",
    name: "Pomodoro & Desk Focus",
    version: "1.0.0",
    author: "Affinity Smart AI",
    category: "Productivity",
    color: "#DC2626",
    accent: "#F87171",
    symbol: "clock.fill",
    builtIn: true,
    configurable: true,
    description: "25m Focus, 50m Deep Work & 5m Break timers with live countdown tile, auto-Caffeine, and spoken Echo Show 5 chimes.",
    autoSwitchApps: [],
    pageName: "focus",
    actions: [
      { id: "focus_25", label: "Focus 25m", color: "#DC2626", symbol: "flame.fill", driver: "pomodoro_start", mode: "focus", minutes: 25 },
      { id: "focus_50", label: "Deep 50m", color: "#B91C1C", symbol: "bolt.fill", driver: "pomodoro_start", mode: "focus", minutes: 50 },
      { id: "break_5", label: "Break 5m", color: "#16A34A", symbol: "cup.and.saucer.fill", driver: "pomodoro_start", mode: "break", minutes: 5 },
      { id: "pause_resume", label: "Pause / Go", color: "#D97706", symbol: "playpause.fill", driver: "pomodoro_toggle" },
      { id: "reset_pomo", label: "Reset Timer", color: "#334155", symbol: "arrow.uturn.backward", driver: "pomodoro_reset" }
    ]
  }
];

function sanitizeUserAddonAction(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Invalid addon action");
  const id = String(raw.id || "").trim().toLowerCase();
  if (!ACTION_ID_RE.test(id)) throw new Error("Invalid action id: " + id);
  const label = String(raw.label || id).replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 24);
  const color = HEX_COLOR_RE.test(String(raw.color || "")) ? String(raw.color) : "#2B2D42";
  const symbol = SYMBOL_RE.test(String(raw.symbol || "")) ? String(raw.symbol) : "sparkles";
  const driver = String(raw.driver || "").trim();

  // Strictly allow only safe declarative drivers in community .addon.json files (zero shell execution!)
  const allowedDrivers = new Set([
    "hotkey", "menu_click", "open_url", "osc_send", "window_snap",
    "obs_set_scene", "obs_toggle_record", "obs_toggle_stream", "obs_toggle_mute", "obs_save_replay",
    "ha_service", "caffeine_toggle", "audio_device",
    "elgato_toggle", "elgato_set", "wled_toggle", "wled_set", "hue_light",
    "midi_cc", "midi_note", "midi_program",
    "pomodoro_start", "pomodoro_toggle", "pomodoro_reset"
  ]);
  if (!allowedDrivers.has(driver)) {
    throw new Error("Unsupported or disallowed addon driver: " + driver);
  }

  const clean = { id, label, color, symbol, driver };
  if (driver === "hotkey") {
    clean.key = String(raw.key || "").trim().toLowerCase().slice(0, 16);
    clean.modifiers = Array.isArray(raw.modifiers)
      ? raw.modifiers.map((m) => String(m || "").trim().toLowerCase()).filter(Boolean).slice(0, 4)
      : [];
  } else if (driver === "menu_click") {
    clean.appName = String(raw.appName || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 64);
    const mp = Array.isArray(raw.menuPath) ? raw.menuPath : [];
    if (mp.length < 2 || mp.length > 5) throw new Error("menu_click requires 2..5 menuPath segments");
    clean.menuPath = mp.map((s) => String(s || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 80));
  } else if (driver === "open_url") {
    const u = String(raw.url || "").trim();
    if (!/^https?:\/\//i.test(u)) throw new Error("open_url must start with http:// or https://");
    clean.url = u.slice(0, 1024);
  } else if (driver === "window_snap") {
    clean.mode = String(raw.mode || "maximize").trim().toLowerCase();
  } else if (driver === "osc_send") {
    clean.host = String(raw.host || "127.0.0.1").trim().slice(0, 128);
    clean.port = Number.parseInt(raw.port, 10) || 8000;
    clean.address = String(raw.address || "/ping").trim().slice(0, 128);
    clean.argsText = String(raw.argsText || "").slice(0, 256);
  } else if (driver === "ha_service") {
    clean.defaultParams = {
      domain: String((raw.defaultParams && raw.defaultParams.domain) || "homeassistant").trim().toLowerCase().slice(0, 32),
      service: String((raw.defaultParams && raw.defaultParams.service) || "toggle").trim().toLowerCase().slice(0, 48),
      entityId: String((raw.defaultParams && raw.defaultParams.entityId) || raw.entityId || "").trim().toLowerCase().slice(0, 96)
    };
  } else if (driver === "obs_set_scene") {
    clean.sceneName = String(raw.sceneName || "").trim().slice(0, 96);
  } else if (driver === "obs_toggle_mute") {
    clean.inputName = String(raw.inputName || "").trim().slice(0, 96);
  } else if (driver === "elgato_set") {
    if (typeof raw.on === "boolean") clean.on = raw.on;
    if (raw.brightness !== undefined) clean.brightness = Math.max(0, Math.min(100, Number(raw.brightness) || 50));
    if (raw.kelvin !== undefined) clean.kelvin = Math.max(2900, Math.min(7000, Number(raw.kelvin) || 4500));
  } else if (driver === "wled_set") {
    if (typeof raw.on === "boolean") clean.on = raw.on;
    if (raw.preset !== undefined) clean.preset = Number.parseInt(raw.preset, 10) || 1;
    if (typeof raw.hexColor === "string") clean.hexColor = raw.hexColor.trim().slice(0, 10);
  } else if (driver === "hue_light") {
    clean.lightId = Number.parseInt(raw.lightId, 10) || 1;
    if (typeof raw.on === "boolean") clean.on = raw.on;
  } else if (driver === "midi_cc") {
    clean.channel = Number.parseInt(raw.channel, 10) || 1;
    clean.cc = Number.parseInt(raw.cc, 10) || 1;
    clean.value = Number.parseInt(raw.value, 10) || 64;
  } else if (driver === "midi_note") {
    clean.channel = Number.parseInt(raw.channel, 10) || 1;
    clean.note = Number.parseInt(raw.note, 10) || 60;
    clean.velocity = Number.parseInt(raw.velocity, 10) || 100;
  } else if (driver === "midi_program") {
    clean.channel = Number.parseInt(raw.channel, 10) || 1;
    clean.program = Number.parseInt(raw.program, 10) || 0;
  } else if (driver === "pomodoro_start") {
    clean.mode = raw.mode === "break" ? "break" : "focus";
    clean.minutes = Math.max(1, Math.min(120, Number.parseInt(raw.minutes, 10) || 25));
  } else if (driver === "audio_device") {
    clean.deviceName = String(raw.deviceName || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 96);
  }

  return clean;
}

function validateUserAddonManifest(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Addon manifest must be a JSON object");
  const id = String(raw.id || "").trim().toLowerCase();
  if (!ADDON_ID_RE.test(id)) {
    throw new Error("Addon id must be 2-40 lowercase letters, digits, _ or -");
  }
  if (BUILTIN_ADDONS.some((b) => b.id === id)) {
    throw new Error("Cannot overwrite built-in addon id: " + id);
  }
  const name = String(raw.name || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 48);
  if (!name) throw new Error("Addon name is required");
  const version = String(raw.version || "1.0.0").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 24);
  const author = String(raw.author || "Community").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 48);
  const category = String(raw.category || "Community").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 32);
  const description = String(raw.description || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 240);
  const color = HEX_COLOR_RE.test(String(raw.color || "")) ? String(raw.color) : "#4F46E5";
  const accent = HEX_COLOR_RE.test(String(raw.accent || "")) ? String(raw.accent) : "#60A5FA";
  const symbol = SYMBOL_RE.test(String(raw.symbol || "")) ? String(raw.symbol) : "puzzlepiece.extension.fill";
  const pageName = String(raw.pageName || id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "addon";
  const autoSwitchApps = Array.isArray(raw.autoSwitchApps)
    ? raw.autoSwitchApps.map((s) => String(s || "").replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 64)).filter(Boolean).slice(0, 8)
    : [];

  if (!Array.isArray(raw.actions) || raw.actions.length === 0 || raw.actions.length > 32) {
    throw new Error("Addon must declare 1 to 32 actions");
  }
  const seenIds = new Set();
  const actions = raw.actions.map((a) => {
    const clean = sanitizeUserAddonAction(a);
    if (seenIds.has(clean.id)) throw new Error("Duplicate action id: " + clean.id);
    seenIds.add(clean.id);
    return clean;
  });

  return {
    schemaVersion: 1,
    id,
    name,
    version,
    author,
    category,
    description,
    color,
    accent,
    symbol,
    pageName,
    autoSwitchApps,
    builtIn: false,
    actions
  };
}

class AddonManager {
  constructor(dataDir, options = {}) {
    this.dataDir = dataDir;
    this.addonsDir = path.join(dataDir, "addons");
    this.settingsPath = path.join(dataDir, "addon_settings.json");
    fs.mkdirSync(this.addonsDir, { recursive: true, mode: 0o700 });

    this.obs = new ObsWebSocketClient();
    this.ha = new HomeAssistantClient();
    this.caffeine = new CaffeineController();
    this.lights = new StudioLightsClient();
    this.midi = new CoreMidiController(options.midiAddonPath || null);
    this.catalog = new PackCatalogService(options.bundledPacksDir || null);
    this.pomodoro = new PomodoroEngine({
      onStateChange: options.onPomodoroTick || (() => {}),
      onAnnounce: options.onPomodoroAnnounce || (() => {}),
      onCaffeine: (wantOn) => {
        if (wantOn && !this.caffeine.isActive()) this.caffeine.toggle();
        else if (!wantOn && this.caffeine.isActive()) this.caffeine.stop();
      }
    });
    this.userAddons = new Map();
    this.settings = this._loadSettings();
    this._applySettings();
    this._loadUserAddons();
  }

  _loadSettings() {
    const defaults = {
      obs: { enabled: false, host: "127.0.0.1", port: 4455, password: "" },
      homeAssistant: { enabled: false, baseUrl: "", token: "" },
      lights: { elgatoHost: "", elgatoPort: 9123, wledHost: "", hueHost: "", hueUser: "" },
      pomodoro: { autoCaffeine: true, announceOnEcho: true }
    };
    if (!fs.existsSync(this.settingsPath)) return defaults;
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
      return {
        obs: {
          enabled: Boolean(raw.obs && raw.obs.enabled),
          host: String((raw.obs && raw.obs.host) || "127.0.0.1").trim().slice(0, 128),
          port: Number.parseInt(raw.obs && raw.obs.port, 10) || 4455,
          password: String((raw.obs && raw.obs.password) || "").slice(0, 256)
        },
        homeAssistant: {
          enabled: Boolean(raw.homeAssistant && raw.homeAssistant.enabled),
          baseUrl: String((raw.homeAssistant && raw.homeAssistant.baseUrl) || "").trim().slice(0, 256),
          token: String((raw.homeAssistant && raw.homeAssistant.token) || "").trim().slice(0, 512)
        },
        lights: {
          elgatoHost: String((raw.lights && raw.lights.elgatoHost) || "").trim().slice(0, 128),
          elgatoPort: Number.parseInt(raw.lights && raw.lights.elgatoPort, 10) || 9123,
          wledHost: String((raw.lights && raw.lights.wledHost) || "").trim().slice(0, 128),
          hueHost: String((raw.lights && raw.lights.hueHost) || "").trim().slice(0, 128),
          hueUser: String((raw.lights && raw.lights.hueUser) || "").trim().slice(0, 128)
        },
        pomodoro: {
          autoCaffeine: raw.pomodoro ? raw.pomodoro.autoCaffeine !== false : true,
          announceOnEcho: raw.pomodoro ? raw.pomodoro.announceOnEcho !== false : true
        }
      };
    } catch (_e) {
      return defaults;
    }
  }

  _applySettings() {
    this.obs.configure(this.settings.obs);
    this.ha.configure(this.settings.homeAssistant);
    this.lights.configure(this.settings.lights);
    this.pomodoro.configure(this.settings.pomodoro);
  }

  getSettings(maskSecrets = true) {
    return {
      obs: {
        enabled: this.settings.obs.enabled,
        host: this.settings.obs.host,
        port: this.settings.obs.port,
        hasPassword: Boolean(this.settings.obs.password),
        password: maskSecrets ? "" : this.settings.obs.password
      },
      homeAssistant: {
        enabled: this.settings.homeAssistant.enabled,
        baseUrl: this.settings.homeAssistant.baseUrl,
        hasToken: Boolean(this.settings.homeAssistant.token),
        token: maskSecrets ? "" : this.settings.homeAssistant.token
      },
      lights: {
        elgatoHost: this.settings.lights.elgatoHost,
        elgatoPort: this.settings.lights.elgatoPort,
        wledHost: this.settings.lights.wledHost,
        hueHost: this.settings.lights.hueHost,
        hasHueUser: Boolean(this.settings.lights.hueUser),
        hueUser: maskSecrets ? "" : this.settings.lights.hueUser
      },
      pomodoro: { ...this.settings.pomodoro },
      midi: this.midi.getStatus()
    };
  }

  saveSettings(patch = {}) {
    if (patch.obs && typeof patch.obs === "object") {
      const next = { ...this.settings.obs };
      if (typeof patch.obs.enabled === "boolean") next.enabled = patch.obs.enabled;
      if (typeof patch.obs.host === "string") next.host = patch.obs.host.trim().slice(0, 128) || "127.0.0.1";
      if (patch.obs.port !== undefined) {
        const p = Number.parseInt(patch.obs.port, 10);
        if (p >= 1 && p <= 65535) next.port = p;
      }
      if (typeof patch.obs.password === "string" && patch.obs.password.length > 0) {
        next.password = patch.obs.password.slice(0, 256);
      } else if (patch.obs.clearPassword) {
        next.password = "";
      }
      this.settings.obs = next;
    }
    if (patch.homeAssistant && typeof patch.homeAssistant === "object") {
      const next = { ...this.settings.homeAssistant };
      if (typeof patch.homeAssistant.enabled === "boolean") next.enabled = patch.homeAssistant.enabled;
      if (typeof patch.homeAssistant.baseUrl === "string") {
        const rawUrl = patch.homeAssistant.baseUrl.trim();
        next.baseUrl = rawUrl ? (validateHaBaseUrl(rawUrl) || "") : "";
      }
      if (typeof patch.homeAssistant.token === "string" && patch.homeAssistant.token.trim().length > 0) {
        next.token = patch.homeAssistant.token.trim().slice(0, 512);
      } else if (patch.homeAssistant.clearToken) {
        next.token = "";
      }
      this.settings.homeAssistant = next;
    }
    if (patch.lights && typeof patch.lights === "object") {
      const next = { ...this.settings.lights };
      if (typeof patch.lights.elgatoHost === "string") {
        const h = patch.lights.elgatoHost.trim();
        next.elgatoHost = h && isPrivateLanHost(h) ? h : "";
      }
      if (patch.lights.elgatoPort !== undefined) {
        const p = Number.parseInt(patch.lights.elgatoPort, 10);
        if (p >= 1 && p <= 65535) next.elgatoPort = p;
      }
      if (typeof patch.lights.wledHost === "string") {
        const h = patch.lights.wledHost.trim();
        next.wledHost = h && isPrivateLanHost(h) ? h : "";
      }
      if (typeof patch.lights.hueHost === "string") {
        const h = patch.lights.hueHost.trim();
        next.hueHost = h && isPrivateLanHost(h) ? h : "";
      }
      if (typeof patch.lights.hueUser === "string" && patch.lights.hueUser.trim().length > 0) {
        next.hueUser = patch.lights.hueUser.trim().slice(0, 128);
      }
      this.settings.lights = next;
    }
    if (patch.pomodoro && typeof patch.pomodoro === "object") {
      const next = { ...this.settings.pomodoro };
      if (typeof patch.pomodoro.autoCaffeine === "boolean") next.autoCaffeine = patch.pomodoro.autoCaffeine;
      if (typeof patch.pomodoro.announceOnEcho === "boolean") next.announceOnEcho = patch.pomodoro.announceOnEcho;
      this.settings.pomodoro = next;
    }
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2) + "\n", { mode: 0o600 });
    this._applySettings();
    return this.getSettings(true);
  }

  _safeAddonFilePath(addonId) {
    if (!ADDON_ID_RE.test(String(addonId || ""))) return null;
    const base = path.basename(`${addonId}.addon.json`);
    const resolved = path.resolve(this.addonsDir, base);
    const rootWithSep = path.resolve(this.addonsDir) + path.sep;
    if (!resolved.startsWith(rootWithSep)) return null;
    return resolved;
  }

  _loadUserAddons() {
    this.userAddons.clear();
    let entries = [];
    try {
      entries = fs.readdirSync(this.addonsDir);
    } catch (_e) {
      return;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".addon.json")) continue;
      const resolved = path.resolve(this.addonsDir, path.basename(entry));
      if (!resolved.startsWith(path.resolve(this.addonsDir) + path.sep)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(resolved, "utf8"));
        const clean = validateUserAddonManifest(raw);
        this.userAddons.set(clean.id, clean);
      } catch (_e) {
        // Ignore malformed user addon
      }
    }
  }

  listAddons() {
    return [...BUILTIN_ADDONS, ...Array.from(this.userAddons.values())];
  }

  getAddon(addonId) {
    const cleanId = String(addonId || "").trim().toLowerCase();
    return BUILTIN_ADDONS.find((a) => a.id === cleanId) || this.userAddons.get(cleanId) || null;
  }

  findAction(addonId, actionId) {
    const addon = this.getAddon(addonId);
    if (!addon) return null;
    const cleanAct = String(actionId || "").trim().toLowerCase();
    const act = addon.actions.find((a) => a.id === cleanAct);
    return act ? { addon, action: act } : null;
  }

  importUserAddon(rawObj) {
    const clean = validateUserAddonManifest(rawObj);
    const targetPath = this._safeAddonFilePath(clean.id);
    if (!targetPath) throw new Error("Unsafe addon filename");
    fs.writeFileSync(targetPath, JSON.stringify(clean, null, 2) + "\n", { mode: 0o600 });
    this.userAddons.set(clean.id, clean);
    return clean;
  }

  deleteUserAddon(addonId) {
    const cleanId = String(addonId || "").trim().toLowerCase();
    if (!this.userAddons.has(cleanId)) return false;
    const targetPath = this._safeAddonFilePath(cleanId);
    if (targetPath && fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    this.userAddons.delete(cleanId);
    return true;
  }

  exportAddon(addonId) {
    const addon = this.getAddon(addonId);
    if (!addon) return null;
    return {
      schemaVersion: 1,
      id: addon.id,
      name: addon.name,
      version: addon.version,
      author: addon.author,
      category: addon.category,
      description: addon.description,
      color: addon.color,
      accent: addon.accent,
      symbol: addon.symbol,
      pageName: addon.pageName,
      autoSwitchApps: addon.autoSwitchApps || [],
      actions: addon.actions
    };
  }

  /**
   * Builds a ready-to-drop Deck Page filled with tiles from an Addon pack,
   * automatically placing Home & Pages navigation buttons in the last two slots.
   */
  buildPagePack(addonId, grid = { rows: 3, columns: 5 }) {
    const addon = this.getAddon(addonId);
    if (!addon) throw new Error("Addon not found: " + addonId);
    const rows = Math.max(2, Math.min(6, Number(grid.rows) || 3));
    const cols = Math.max(3, Math.min(8, Number(grid.columns) || 5));
    const totalSlots = rows * cols;
    const usableSlots = Math.max(1, totalSlots - 2);

    const buttons = [];
    let idx = 0;

    // Inject live tiles first for OBS, Mac Tricks, Pomodoro, or Studio Lights
    if (addon.id === "obs-studio" && idx < usableSlots) {
      buttons.push({
        row: 0, col: 0, label: "OBS Status", color: "#1E293B", symbol: "video.fill",
        colSpan: cols >= 4 ? 2 : 1,
        action: { type: "live", widget: "obs_status" }
      });
      idx += cols >= 4 ? 2 : 1;
    } else if (addon.id === "mac-pro-tricks" && idx < usableSlots) {
      buttons.push({
        row: 0, col: 0, label: "Caffeine", color: "#D97706", symbol: "cup.and.saucer.fill",
        action: { type: "live", widget: "caffeine_status" }
      });
      idx += 1;
    } else if (addon.id === "pomodoro-focus" && idx < usableSlots) {
      buttons.push({
        row: 0, col: 0, label: "Focus Timer", color: "#DC2626", symbol: "clock.fill",
        colSpan: cols >= 4 ? 2 : 1,
        action: { type: "live", widget: "pomodoro_status" }
      });
      idx += cols >= 4 ? 2 : 1;
    } else if (addon.id === "studio-lights" && idx < usableSlots) {
      buttons.push({
        row: 0, col: 0, label: "Key Light", color: "#D97706", symbol: "lightbulb.fill",
        action: { type: "live", widget: "elgato_light" }
      });
      idx += 1;
    }

    for (const act of addon.actions) {
      if (idx >= usableSlots) break;
      if (addon.id === "mac-pro-tricks" && act.id === "caffeine_toggle") continue;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const btn = {
        row: r,
        col: c,
        label: act.label.slice(0, 24),
        color: act.color || addon.color || "#2B2D42",
        symbol: act.symbol || addon.symbol || "sparkles",
        action: {
          type: "addon",
          addonId: addon.id,
          actionId: act.id,
          params: act.defaultParams ? { ...act.defaultParams } : {}
        }
      };
      if (act.confirmDefault) btn.confirm = true;
      buttons.push(btn);
      idx += 1;
    }

    // Add Home & Pages buttons at bottom-right
    const homeIdx = totalSlots - 2;
    const pagesIdx = totalSlots - 1;
    buttons.push({
      row: Math.floor(homeIdx / cols),
      col: homeIdx % cols,
      label: "Home",
      color: "#1E293B",
      symbol: "house.fill",
      action: { type: "page", page: "home" }
    });
    buttons.push({
      row: Math.floor(pagesIdx / cols),
      col: pagesIdx % cols,
      label: "Pages",
      color: "#0F766E",
      symbol: "square.grid.2x2.fill",
      action: { type: "page", page: "__pages__" }
    });

    return {
      pageName: addon.pageName || addon.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24),
      autoSwitchApps: addon.autoSwitchApps || [],
      buttons
    };
  }

  async executeAddonAction(action, bridgeCtx) {
    const found = this.findAction(action.addonId, action.actionId);
    if (!found) {
      return { ok: false, warning: `Addon action not found: ${action.addonId}/${action.actionId}` };
    }
    const { action: def } = found;
    const params = { ...(def.defaultParams || {}), ...(action.params || {}) };

    switch (def.driver) {
      case "hotkey": {
        if (!bridgeCtx || typeof bridgeCtx.execHotkey !== "function") {
          return { ok: false, warning: "Hotkey bridge unavailable" };
        }
        return bridgeCtx.execHotkey({ key: def.key, modifiers: def.modifiers || [] });
      }
      case "open_url": {
        if (!bridgeCtx || typeof bridgeCtx.execOpenUrl !== "function") {
          return { ok: false, warning: "URL bridge unavailable" };
        }
        return bridgeCtx.execOpenUrl(def.url);
      }
      case "menu_click": {
        const appName = params.appName !== undefined && String(params.appName).trim()
          ? String(params.appName).trim()
          : (def.appName || "");
        let menuPath = def.menuPath;
        if (typeof params.menuPathText === "string" && params.menuPathText.trim()) {
          menuPath = params.menuPathText.split(">").map((s) => s.trim()).filter(Boolean);
        }
        return clickAppMenu(appName, menuPath);
      }
      case "window_snap": {
        return runWindowAction(params.mode || def.mode || "maximize");
      }
      case "caffeine_toggle": {
        const res = this.caffeine.toggle();
        return { ok: !res.warning, label: res.label, warning: res.warning };
      }
      case "audio_device": {
        return setAudioDevice(params.deviceName || def.deviceName || "", params.direction || "output");
      }
      case "obs_toggle_record":
        return this.obs.toggleRecord();
      case "obs_toggle_stream":
        return this.obs.toggleStream();
      case "obs_set_scene":
        return this.obs.setScene(params.sceneName || def.sceneName || "");
      case "obs_toggle_mute":
        return this.obs.toggleInputMute(params.inputName || def.inputName || "");
      case "obs_save_replay":
        return this.obs.saveReplayBuffer();
      case "obs_studio_mode":
        return this.obs.toggleStudioMode();
      case "ha_service": {
        const entityId = String(params.entityId || "").trim().toLowerCase();
        const domain = String(params.domain || (entityId.includes(".") ? entityId.split(".")[0] : "homeassistant")).trim().toLowerCase();
        const service = String(params.service || "toggle").trim().toLowerCase();
        return this.ha.callService(domain, service, entityId ? { entity_id: entityId } : {});
      }
      case "osc_send": {
        const host = params.host || def.host || "127.0.0.1";
        const port = params.port || def.port || 8000;
        const address = params.address || def.address || "/ping";
        const args = parseOscArgString(params.argsText !== undefined ? params.argsText : (def.argsText || ""));
        return sendOscMessage({ host, port, address, args });
      }
      case "elgato_toggle":
        return this.lights.toggleElgato(params.host || "");
      case "elgato_set":
        return this.lights.setElgato({
          on: params.on !== undefined ? params.on : def.on,
          brightness: params.brightness !== undefined ? params.brightness : def.brightness,
          kelvin: params.kelvin !== undefined ? params.kelvin : def.kelvin,
          host: params.host || ""
        });
      case "wled_toggle":
        return this.lights.toggleWled(params.host || "");
      case "wled_set":
        return this.lights.setWled({
          on: params.on !== undefined ? params.on : def.on,
          preset: params.preset !== undefined ? params.preset : def.preset,
          hexColor: params.hexColor !== undefined ? params.hexColor : def.hexColor,
          host: params.host || ""
        });
      case "hue_light":
        return this.lights.setHueLight({
          lightId: params.lightId !== undefined ? params.lightId : (def.lightId || 1),
          on: params.on !== undefined ? params.on : def.on
        });
      case "midi_cc":
        return this.midi.sendCC({
          channel: params.channel ?? def.channel ?? 1,
          cc: params.cc ?? def.cc ?? 1,
          value: params.value ?? def.value ?? 64
        });
      case "midi_note":
        return this.midi.sendNotePulse({
          channel: params.channel ?? def.channel ?? 1,
          note: params.note ?? def.note ?? 60,
          velocity: params.velocity ?? def.velocity ?? 100
        });
      case "midi_program":
        return this.midi.sendProgram({
          channel: params.channel ?? def.channel ?? 1,
          program: params.program ?? def.program ?? 0
        });
      case "pomodoro_start":
        return this.pomodoro.start(params.mode || def.mode || "focus", params.minutes || def.minutes || 25);
      case "pomodoro_toggle":
        return this.pomodoro.togglePause();
      case "pomodoro_reset":
        return this.pomodoro.reset();
      default:
        return { ok: false, warning: `Unsupported addon driver: ${def.driver}` };
    }
  }

  async fetchOnlineCatalog(forceRefresh = false) {
    const catalog = await this.catalog.fetchCatalog({ forceRefresh });
    const installedIds = new Set(this.listAddons().map((a) => a.id));
    return {
      ...catalog,
      packs: (catalog.packs || []).map((p) => ({
        ...p,
        installed: installedIds.has(p.id)
      }))
    };
  }

  async installOnlinePack(packFile) {
    const raw = await this.catalog.fetchPackManifest(packFile);
    return this.importUserAddon(raw);
  }

  async testElgato() {
    return this.lights.getElgatoState();
  }

  async testWled() {
    return this.lights.toggleWled();
  }

  testMidi() {
    const st = this.midi.getStatus();
    if (!st.available) return { ok: false, error: "CoreMIDI virtual port unavailable", status: st };
    const sent = this.midi.sendNotePulse({ channel: 1, note: 60, velocity: 100 });
    return { ok: sent.ok, label: sent.label, status: st };
  }

  async testObs() {
    return this.obs.testConnection();
  }

  async testHomeAssistant() {
    const conn = await this.ha.testConnection();
    if (!conn.ok) return conn;
    const list = await this.ha.listEntities(60);
    return { ok: true, message: conn.message, entities: list.entities || [] };
  }

  async listAudioDevices() {
    return listAudioDevices();
  }

  stop() {
    this.obs.disconnect();
    this.caffeine.stop();
    this.pomodoro.stop();
  }
}

module.exports = {
  ADDON_ID_RE,
  ACTION_ID_RE,
  BUILTIN_ADDONS,
  validateUserAddonManifest,
  AddonManager
};
