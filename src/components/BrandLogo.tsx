import React from "react";

interface BrandLogoProps {
  className?: string;
  variant?: "full" | "mark";
}

export function BrandLogo({
  className = "h-7 w-auto",
  variant = "full",
}: BrandLogoProps) {
  if (variant === "mark") {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={className}
      >
        <g className="text-[var(--accent)]">
          <rect
            x="4"
            y="6"
            width="18"
            height="22"
            rx="4"
            transform="rotate(-8 13 17)"
            fill="currentColor"
            fillOpacity="0.26"
          />
          <rect x="9.5" y="4.5" width="18.5" height="23" rx="4.5" fill="currentColor" />
          <circle cx="18.75" cy="13.5" r="3.75" fill="var(--accent-fg)" />
          <rect
            x="14.25"
            y="20.25"
            width="9"
            height="2"
            rx="1"
            fill="var(--accent-fg)"
            fillOpacity="0.85"
          />
        </g>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 168 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Ngapal Jepang"
      className={className}
    >
      <g className="text-[var(--accent)]">
        {/* Back flashcard */}
        <rect
          x="4"
          y="6"
          width="18"
          height="22"
          rx="4"
          transform="rotate(-8 13 17)"
          fill="currentColor"
          fillOpacity="0.26"
        />
        {/* Front flashcard */}
        <rect x="9.5" y="4.5" width="18.5" height="23" rx="4.5" fill="currentColor" />
        {/* Hinomaru */}
        <circle cx="18.75" cy="13.5" r="3.75" fill="var(--accent-fg)" />
        {/* Minimalist recall line */}
        <rect
          x="14.25"
          y="20.25"
          width="9"
          height="2"
          rx="1"
          fill="var(--accent-fg)"
          fillOpacity="0.85"
        />
      </g>
      <text
        x="37"
        y="21.5"
        fill="var(--foreground)"
        fontFamily="var(--font-serif)"
        fontSize="16"
        fontWeight="700"
        letterSpacing="-0.02em"
      >
        Ngapal Jepang
      </text>
    </svg>
  );
}
