"use strict";

class PomodoroEngine {
  constructor(hooks = {}) {
    this.onStateChange = hooks.onStateChange || (() => {});
    this.onAnnounce = hooks.onAnnounce || (() => {});
    this.onCaffeine = hooks.onCaffeine || (() => {});
    this.onLightCue = hooks.onLightCue || (() => {});

    this.autoCaffeine = true;
    this.announceOnEcho = true;

    this.mode = "idle"; // idle | focus | break
    this.running = false;
    this.remainingSec = 0;
    this.totalSec = 0;
    this.completedSessions = 0;
    this._timer = null;
  }

  configure({ autoCaffeine, announceOnEcho } = {}) {
    if (typeof autoCaffeine === "boolean") this.autoCaffeine = autoCaffeine;
    if (typeof announceOnEcho === "boolean") this.announceOnEcho = announceOnEcho;
  }

  getState() {
    const mins = Math.floor(this.remainingSec / 60);
    const secs = this.remainingSec % 60;
    const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return {
      mode: this.mode,
      running: this.running,
      remainingSec: this.remainingSec,
      totalSec: this.totalSec,
      formatted,
      completedSessions: this.completedSessions,
      autoCaffeine: this.autoCaffeine,
      announceOnEcho: this.announceOnEcho
    };
  }

  start(mode = "focus", minutes = 25) {
    const cleanMode = mode === "break" ? "break" : "focus";
    const clampedMin = Math.max(1, Math.min(120, Number.parseInt(minutes, 10) || (cleanMode === "break" ? 5 : 25)));
    this._clearTimer();
    this.mode = cleanMode;
    this.running = true;
    this.totalSec = clampedMin * 60;
    this.remainingSec = this.totalSec;
    this._startInterval();

    if (cleanMode === "focus" && this.autoCaffeine) {
      this.onCaffeine(true);
    }
    this.onLightCue(cleanMode);
    if (this.announceOnEcho) {
      this.onAnnounce(
        cleanMode === "focus"
          ? `Focus session started for ${clampedMin} minutes.`
          : `Break timer started for ${clampedMin} minutes.`
      );
    }
    this.onStateChange(this.getState());
    return { ok: true, label: `${cleanMode === "focus" ? "Focus" : "Break"} ${clampedMin}m started` };
  }

  togglePause() {
    if (this.mode === "idle") {
      return this.start("focus", 25);
    }
    if (this.running) {
      this._clearTimer();
      this.running = false;
      this.onStateChange(this.getState());
      return { ok: true, label: "Pomodoro Paused" };
    }
    this.running = true;
    this._startInterval();
    this.onStateChange(this.getState());
    return { ok: true, label: "Pomodoro Resumed" };
  }

  reset() {
    this._clearTimer();
    const wasFocus = this.mode === "focus";
    this.mode = "idle";
    this.running = false;
    this.remainingSec = 0;
    this.totalSec = 0;
    if (wasFocus && this.autoCaffeine) {
      this.onCaffeine(false);
    }
    this.onStateChange(this.getState());
    return { ok: true, label: "Pomodoro Reset" };
  }

  _startInterval() {
    this._clearTimer();
    this._timer = setInterval(() => {
      if (!this.running) return;
      this.remainingSec = Math.max(0, this.remainingSec - 1);
      if (this.remainingSec === 0) {
        const finishedMode = this.mode;
        this._clearTimer();
        this.running = false;
        this.mode = "idle";
        if (finishedMode === "focus") {
          this.completedSessions += 1;
          if (this.autoCaffeine) this.onCaffeine(false);
        }
        this.onLightCue("done");
        if (this.announceOnEcho) {
          this.onAnnounce(
            finishedMode === "focus"
              ? "Focus session complete! Time for a short break."
              : "Break is over. Ready when you are!"
          );
        }
      }
      this.onStateChange(this.getState());
    }, 1000);
  }

  _clearTimer() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  stop() {
    this._clearTimer();
  }
}

module.exports = {
  PomodoroEngine
};
