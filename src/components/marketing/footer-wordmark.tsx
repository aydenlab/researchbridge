/**
 * The name set very large in fine vertical lines, closing every public page.
 * Decorative: the footer above already names the site for screen readers.
 */
export function FooterWordmark() {
  return (
    <div aria-hidden="true" className="overflow-hidden bg-forest-deep">
      <svg viewBox="0 0 1200 230" className="block w-full select-none" preserveAspectRatio="xMidYMid meet">
        <defs>
          <pattern id="rb-lines" width="24" height="230" patternUnits="userSpaceOnUse">
            <rect x="0" width="1.6" height="230" fill="#f2efe6" opacity="0.85" />
            <rect x="4" width="0.8" height="230" fill="#f2efe6" opacity="0.4" />
            <rect x="8" width="1.2" height="230" fill="#f2efe6" opacity="0.6" />
            <rect x="12" width="0.8" height="230" fill="#f2efe6" opacity="0.35" />
            <rect x="16" width="1.6" height="230" fill="#f2efe6" opacity="0.7" />
            <rect x="20" width="0.8" height="230" fill="#f2efe6" opacity="0.45" />
          </pattern>
        </defs>
        <rect width="1200" height="200" fill="url(#rb-lines)" />
        <text
          x="600"
          y="146"
          textAnchor="middle"
          textLength="1130"
          lengthAdjust="spacingAndGlyphs"
          fontSize="170"
          fontWeight="600"
          fill="#123028"
          fillOpacity="0.88"
          style={{ fontFamily: "var(--font-display)" }}
        >
          researchbridge
        </text>
      </svg>
    </div>
  );
}
