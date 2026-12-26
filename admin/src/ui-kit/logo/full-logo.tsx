interface IProps {
  noText?: boolean;
  size: number;
  productName: string;
}

export const FullLogo = ({ noText = false, size, productName }: IProps) => {
  const mark = (
    <svg
      data-testid={noText ? "short-logo" : undefined}
      width={Math.round((size * 147) / 154)}
      height={size}
      viewBox="0 0 147 154"
      fill="currentColor"
      aria-hidden="true"
      className="block shrink-0"
    >
      <path d="M146.36 108.363L68.1539 154L58.3027 148.17V84.8408L136.509 40.209L146.36 45.8382V108.363Z" />
      <path d="M88.0574 68.154L9.85117 113.791L0 107.961V44.6319L78.2063 0L88.0574 5.62924V68.154Z" />
    </svg>
  );

  if (noText) {
    return mark;
  }

  return (
    <span
      data-testid="full-logo"
      className="inline-flex items-center gap-2 text-lg leading-none font-semibold tracking-[-0.04em]"
    >
      {mark}
      {productName === "Zaytra" ? "zaytra" : productName}
    </span>
  );
};
