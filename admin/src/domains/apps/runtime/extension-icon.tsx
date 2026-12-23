const styles = {
  icon: "rounded-sm block flex-none object-contain",
};

export interface ExtensionIconMetadata {
  readonly url: string;
  readonly alt: string;
}

export function ExtensionIcon({
  icon,
  size,
  decorative = false,
}: {
  icon: ExtensionIconMetadata;
  size: number;
  decorative?: boolean;
}) {
  return (
    <img
      alt={decorative ? "" : icon.alt}
      aria-hidden={decorative || undefined}
      className={styles.icon}
      height={size}
      src={icon.url}
      width={size}
    />
  );
}
