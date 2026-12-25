interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  size?: 'md' | 'sm';
}

export function ToggleSwitch({ checked, onChange, ariaLabel, size = 'md' }: ToggleSwitchProps) {
  const isSmall = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="min-w-[44px] min-h-[44px] inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sapphire"
    >
      <span
        className={`relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 ${
          isSmall ? 'h-5 w-9' : 'h-6 w-11'
        } ${
          checked
            ? 'border-sapphire/60 bg-gradient-to-r from-sapphire to-amethyst'
            : 'border-outline-variant bg-surface-container-high'
        }`}
      >
        <span
          className={`pointer-events-none inline-block rounded-full transition-transform duration-150 ${
            isSmall ? 'h-3.5 w-3.5' : 'h-4.5 w-4.5'
          } ${
            checked
              ? `${isSmall ? 'translate-x-[18px]' : 'translate-x-[22px]'} bg-on-surface`
              : 'translate-x-[2px] bg-on-surface-variant'
          }`}
        />
      </span>
    </button>
  );
}
