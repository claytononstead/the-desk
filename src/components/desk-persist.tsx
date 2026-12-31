import { useEffect } from "react";
import { DESK_BROWSER_KEYS } from "@/lib/desk/persist-keys";
import { loadDeskKv, saveDeskKv } from "@/lib/worker/kv";

/** Restore missing browser keys from Postgres, then keep a server copy of later writes. */
export function DeskPersist() {
  useEffect(() => {
    let stop = false;
    void loadDeskKv()
      .then((rows) => {
        if (stop) return;
        for (const key of DESK_BROWSER_KEYS) {
          if (localStorage.getItem(key) != null) continue;
          const value = rows[key];
          if (value != null) localStorage.setItem(key, value);
        }
      })
      .catch(() => undefined);

    const push = () => {
      for (const key of DESK_BROWSER_KEYS) {
        const value = localStorage.getItem(key);
        if (value == null) continue;
        void saveDeskKv({ data: { key, value } }).catch(() => undefined);
      }
    };
    const timer = window.setInterval(push, 15000);
    window.addEventListener("desk-misses", push);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("desk-misses", push);
    };
  }, []);
  return null;
}
