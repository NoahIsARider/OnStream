"use client";

import { useState, useEffect, useCallback } from "react";

export type TimerMode = "work" | "shortBreak" | "longBreak";

const MODE_DURATIONS: Record<TimerMode, number> = {
  work: 25 * 60, shortBreak: 5 * 60, longBreak: 15 * 60,
};
const STORAGE_KEY = "onstream.session.v1";

interface Session {
  mode: TimerMode;
  timeLeft: number;
  deadline: number | null;
  completedSessions: number;
  totalWorkTime: number;
  history: number[];
}

const INITIAL: Session = {
  mode: "work", timeLeft: MODE_DURATIONS.work, deadline: null,
  completedSessions: 0, totalWorkTime: 0, history: [],
};

function advance(state: Session, now: number): Session {
  if (state.deadline === null) return state;
  const left = Math.max(0, Math.ceil((state.deadline - now) / 1000));
  if (left > 0) return left === state.timeLeft ? state : { ...state, timeLeft: left };
  const work = state.mode === "work";
  const completedSessions = state.completedSessions + Number(work);
  const mode = work ? completedSessions % 4 === 0 ? "longBreak" : "shortBreak" : "work";
  const history = work ? [...new Set([state.deadline, ...state.history])].slice(0, 100) : state.history;
  return {
    mode, timeLeft: MODE_DURATIONS[mode], deadline: null, completedSessions,
    totalWorkTime: state.totalWorkTime + (work ? MODE_DURATIONS.work : 0), history,
  };
}

function load(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const state: Session | null = raw ? JSON.parse(raw) : null;
    if (!state || !Object.hasOwn(MODE_DURATIONS, state.mode) ||
        !Number.isFinite(state.timeLeft) || state.timeLeft < 0 ||
        state.timeLeft > MODE_DURATIONS[state.mode] ||
        !(state.deadline === null || Number.isFinite(state.deadline)) ||
        !Number.isInteger(state.completedSessions) || state.completedSessions < 0 ||
        !Number.isFinite(state.totalWorkTime) || state.totalWorkTime < 0 ||
        !Array.isArray(state.history) || !state.history.every(Number.isFinite)) return null;
    return advance(state, Date.now());
  } catch {
    return null;
  }
}

export function usePomodoro() {
  const [state, setState] = useState<Session>(INITIAL);
  const [persist, setPersist] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const restored = load();
    if (restored) {
      setState(restored);
      setPersist(true);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      if (persist) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Timing remains usable when browser storage is unavailable.
    }
  }, [persist, ready, state]);

  const running = state.deadline !== null;
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const now = Date.now();
      setState((previous) => advance(previous, now));
    };
    const interval = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);

  const start = useCallback(() => {
    const now = Date.now();
    setState((previous) => previous.deadline === null
      ? { ...previous, deadline: now + previous.timeLeft * 1000 }
      : previous);
  }, []);

  const pause = useCallback(() => {
    const now = Date.now();
    setState((previous) => ({ ...advance(previous, now), deadline: null }));
  }, []);

  const reset = useCallback(() => {
    setState((previous) => ({
      ...previous, deadline: null, timeLeft: MODE_DURATIONS[previous.mode],
    }));
  }, []);

  const skip = useCallback(() => {
    setState((previous) => {
      const mode = previous.mode === "work" ? "shortBreak" : "work";
      return { ...previous, mode, timeLeft: MODE_DURATIONS[mode], deadline: null };
    });
  }, []);

  const setMode = useCallback((mode: TimerMode) => {
    setState((previous) => ({ ...previous, mode, timeLeft: MODE_DURATIONS[mode], deadline: null }));
  }, []);

  const clearHistory = useCallback(() => {
    setState((previous) => ({ ...previous, history: [], completedSessions: 0, totalWorkTime: 0 }));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
          ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))) return;
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.code === "KeyP") {
        event.preventDefault();
        if (running) pause();
        else start();
      } else if (event.code === "KeyR") {
        event.preventDefault();
        reset();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, pause, reset, start]);

  const formatTime = (seconds: number) =>
    `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;

  return {
    ...state, isRunning: running, start, pause, reset, skip, setMode,
    formatTime, persist, setPersist, clearHistory,
    progress: 1 - state.timeLeft / MODE_DURATIONS[state.mode],
    duration: MODE_DURATIONS[state.mode],
  };
}
