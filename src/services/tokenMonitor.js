// src/services/tokenMonitor.js
import { isTokenExpired } from "../Redux/Slice/AxiosInstance";


class TokenMonitor {
  constructor() {
    this.dispatch = null;

    this.onSilentRefresh = null;   // async () => {}
    this.onSessionExpired = null;  // () => {}

    this.tokenInterval = null;
    this.isRefreshing = false;

    // Activity
    this.lastActivityMem = Date.now();
    this.activityHandler = null;
    this.events = ["mousedown", "keydown", "scroll", "touchstart", "click", "mousemove"];

    // Tune these
    this.TOKEN_CHECK_INTERVAL = 30 * 1000;  // check every 30 seconds
    this.ACTIVITY_WRITE_THROTTLE = 10 * 1000; // write lastActivity at most every 10s
    this.INACTIVITY_TIMEOUT = 10 * 60 * 1000; // 10 minutes inactivity -> treat as inactive
  }

  init({ dispatch, onSilentRefresh, onSessionExpired }) {
    this.dispatch = dispatch;
    this.onSilentRefresh = onSilentRefresh;
    this.onSessionExpired = onSessionExpired;

    this.ensureActivityKeys();
    this.setupActivityListeners();
    this.start();

    // immediate run
    this.checkNow();
  }

  ensureActivityKeys() {
    try {
      const now = Date.now();
      if (!localStorage.getItem("loginTime")) localStorage.setItem("loginTime", String(now));
      if (!localStorage.getItem("lastActivity")) localStorage.setItem("lastActivity", String(now));
    } catch (e) {
      console.error("Failed initializing activity keys", e);
    }
  }

  start() {
    this.stop();
    this.tokenInterval = setInterval(() => this.checkNow(), this.TOKEN_CHECK_INTERVAL);
  }

  stop() {
    if (this.tokenInterval) {
      clearInterval(this.tokenInterval);
      this.tokenInterval = null;
    }
  }

  cleanup() {
    this.stop();
    this.removeActivityListeners();
  }

  setupActivityListeners() {
    this.removeActivityListeners();

    this.activityHandler = () => {
      const now = Date.now();
      if (now - this.lastActivityMem < this.ACTIVITY_WRITE_THROTTLE) return;

      this.lastActivityMem = now;
      try {
        localStorage.setItem("lastActivity", String(now));
      } catch (e) {
        console.error("Failed writing lastActivity", e);
      }
    };

    this.events.forEach((ev) => {
      document.addEventListener(ev, this.activityHandler, { passive: true });
    });
  }

  removeActivityListeners() {
    if (!this.activityHandler) return;
    this.events.forEach((ev) => document.removeEventListener(ev, this.activityHandler));
    this.activityHandler = null;
  }

  getStoredUser() {
    try {
      const raw = localStorage.getItem("user");
      if (!raw) return null;
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      return null;
    }
  }

  getAccessTokenFromStorage() {
    return this.getStoredUser()?.accessToken || null;
  }

  isInactive() {
    try {
      const loginTime = Number(localStorage.getItem("loginTime") || 0);
      const lastActivity = Number(localStorage.getItem("lastActivity") || 0);
      const last = lastActivity || loginTime || Date.now();
      return Date.now() - last >= this.INACTIVITY_TIMEOUT;
    } catch {
      return false;
    }
  }

  /* Record that the session was expired by the monitor. Persisted so a
     page reload cannot immediately expire the session again (loop guard). */
  expireSessionOnce() {
    try {
      const last = Number(sessionStorage.getItem("franko_session_expired_at") || 0);
      if (Date.now() - last < 60 * 1000) {
        /* Already expired less than a minute ago — never do it twice. */
        return;
      }
      sessionStorage.setItem("franko_session_expired_at", String(Date.now()));
    } catch {
      /* sessionStorage unavailable — continue, cleanup() below still limits repeats */
    }
    if (this.onSessionExpired) this.onSessionExpired();
    this.cleanup();
  }

  async checkNow() {
    if (this.isRefreshing) return;

    const stored = this.getStoredUser();
    const token = stored?.accessToken || null;
    if (!token) return;

    /* isTokenExpired() only reports true for a *decodable* JWT whose exp
       is in the past — opaque/undecodable tokens are never treated as
       expired (the server's 401 remains the source of truth). */
    const expired = isTokenExpired(token);
    if (!expired) return;

    const inactive = this.isInactive();

    if (inactive) {
      // token expired + inactive => logout + redirect (once per minute max)
      this.expireSessionOnce();
      return;
    }

    // token expired + active => try a silent refresh, but only when a
    // refresh token actually exists. Previously the refresh helper logged
    // the user out whenever no refresh token was stored, which kicked
    // active users to the login page again and again ("flashing login").
    const refreshToken = stored?.refreshToken;
    if (!refreshToken || typeof refreshToken !== "string" || refreshToken.trim() === "") {
      /* Nothing to refresh with — keep the user signed in. If the token is
         truly dead, the next API call gets a 401 and handleUnauthorized()
         performs ONE clean redirect to the login page. */
      return;
    }

    if (!this.onSilentRefresh) return;

    try {
      this.isRefreshing = true;
      await this.onSilentRefresh();
    } catch (e) {
      console.error("Silent refresh failed, expiring session", e);
      this.expireSessionOnce();
    } finally {
      this.isRefreshing = false;
    }
  }
}

export const tokenMonitor = new TokenMonitor();