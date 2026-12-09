import { Ubuntu, Ubuntu_Mono } from "next/font/google";

export const ubuntu = Ubuntu({
  subsets: ["cyrillic"],
  weight: ["400", "500", "700"],
  variable: "--font-ubuntu",
  display: "swap",
});

export const ubuntuMono = Ubuntu_Mono({
  subsets: ["cyrillic"],
  weight: ["400", "700"],
  variable: "--font-ubuntu-mono",
  display: "swap",
});
