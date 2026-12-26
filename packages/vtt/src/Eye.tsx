/** Whose eyes the map is seen through: open for the one, shut for the rest. */
export function Eye({ open, name, disabled, pick }: { open: boolean; name: string; disabled?: boolean; pick: () => void }) {
  return (
    <button className={open ? "eye open" : "eye"} aria-pressed={open} disabled={disabled} aria-label={`See through ${name}`} title={disabled ? `${name}: no token on this map` : open ? `Seeing through ${name}` : `See through ${name}`} onClick={pick}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {open ? (
          <>
            <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" fill="currentColor" />
          </>
        ) : (
          <path d="M2.5 10c2 3 5.2 5 9.5 5s7.5-2 9.5-5M5.5 13.2 4 16M12 15v3.2M18.5 13.2 20 16" />
        )}
      </svg>
    </button>
  );
}
