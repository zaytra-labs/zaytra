interface IProps {
  noText?: boolean;
  theme?: "dark" | "light";
  size: number;
  gradient?: boolean;
}

const X = 520;
const Y = 115;

const getLogoWidth = (size: number) => {
  return Math.round(size * (X / Y));
};

export const FullLogo = ({ noText = false, theme = "light", size }: IProps) => {
  const noTextWidth = size * 1.15;
  const width = noText ? noTextWidth : getLogoWidth(size);
  const height = size;

  const textColor = theme === "light" ? "var(--ant-color-text)" : "var(--ant-color-bg-layout)";
  const markColor = theme === "light" ? "var(--ant-color-bg-layout)" : "var(--ant-color-text)";

  return (
    <svg
      data-testid={noText ? "short-logo" : "full-logo"}
      width={width}
      height={height}
      viewBox={`0 0 ${noText ? Y * 1.15 : X} ${Y}`}
      fill="none"
    >
      <rect x="6" y="6" width="103" height="103" rx="24" fill={textColor} />
      <path
        d="M34 34H81L34 81H81"
        stroke={markColor}
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {!noText && (
        <text
          x="140"
          y="88"
          fill={textColor}
          fontSize="92"
          fontWeight="700"
          fontFamily="inherit"
          letterSpacing="-2"
        >
          zaytra
        </text>
      )}
    </svg>
  );
};
