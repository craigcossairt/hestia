export function PodArt() {
  return (
    <svg
      className="pod-art"
      viewBox="0 0 155 112"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <defs>
        <g id="pod">
          <path
            d="M8 37C26 6 86 1 120 17Q134 23 142 34Q119 32 113 41C87 56 33 51 8 37Z"
            fill="var(--color-card)"
          />
          <path d="M9 37C43 42 97 56 135 30M19 29Q45 13 78 14M114 17Q125 19 131 26M36 45L33 41M43 46L39 42M51 48L48 44M108 44L104 41M94 48L90 45M24 27L20 33M33 23L30 29" />
          <g fill="var(--color-paper)">
            <circle cx="38" cy="33" r="8" />
            <circle cx="56" cy="30" r="10" />
            <circle cx="78" cy="29" r="11" />
            <circle cx="100" cy="30" r="10" />
            <circle cx="117" cy="28" r="6" />
          </g>
          <path d="M33 34q2 5 6 4M49 30q2 8 9 7M71 30q2 8 10 7M95 34q3 4 7 2M113 29q1 3 4 2M11 36Q3 35 4 29M13 35Q12 29 18 24M142 34q6 3 8 0" />
        </g>
      </defs>
      <path d="M10 84C0 63 13 45 43 33C61 26 49 9 37 16C31 19 35 28 39 22M27 71Q14 56 3 63Q11 78 27 71ZM15 84Q2 82 7 92" />
      <use href="#pod" transform="translate(0 26) rotate(10 77 30)" />
      <use href="#pod" transform="translate(-2 21) rotate(-34 77 30)" />
      <circle cx="113" cy="93" r="10" fill="var(--cook-spot)" />
      <circle cx="136" cy="80" r="8" />
      <path d="M107 94q2 6 7 5M131 80q1 5 6 5M78 100l12 1m-5-6l7 1m42 3l8-1" />
    </svg>
  );
}
