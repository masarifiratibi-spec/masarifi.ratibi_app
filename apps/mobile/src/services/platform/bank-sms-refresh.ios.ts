// Send invalidations only. Each screen reads through its own current session.
const listeners = new Set<() => void>();

export function watchBankSmsSetup(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function announceBankSmsSetup() {
  listeners.forEach((listener) => listener());
}

export function scheduleBankSmsRefresh(refresh: () => Promise<void>) {
  let cancelled = false;
  const timer = setTimeout(() => {
    void refresh().then(() => {
      if (!cancelled) announceBankSmsSetup();
    }).catch(() => undefined);
  }, listeners.size ? 50 : 350);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
