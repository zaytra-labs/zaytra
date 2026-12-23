/** Observe Node's error channels without taking over fatal process termination. */
export function observeProcessErrors(
  capture: (error: unknown, operation: string) => void,
): () => void {
  const uncaught = (error: Error) => capture(error, "process.uncaught");
  const warning = (error: Error) => {
    // In warn mode Node emits the reason and a second explanatory warning.
    if (
      !installed &&
      error.name === "UnhandledPromiseRejectionWarning" &&
      !error.message.startsWith("Unhandled promise rejection.")
    ) {
      capture(error, "process.unhandled_rejection");
    }
  };
  const rejected = (reason: unknown) => capture(reason, "process.unhandled_rejection");
  let installed = false;
  const argumentsText = `${process.env.NODE_OPTIONS ?? ""} ${process.execArgv.join(" ")}`;
  const modes = [
    ...argumentsText.matchAll(
      /--unhandled-rejections(?:=|\s+)(strict|throw|warn-with-error-code|warn|none)/g,
    ),
  ];
  const mode = modes.at(-1)?.[1] ?? "throw";
  const synchronize = () => {
    const others = process
      .listeners("unhandledRejection")
      .filter((listener) => listener !== rejected);
    // A listener would suppress Node's default throw/warn-with-error-code behavior.
    const allowed = mode === "none" || others.length > 0;
    if (allowed && !installed) {
      installed = true;
      process.on("unhandledRejection", rejected);
    }
    if (!allowed && installed) {
      installed = false;
      process.off("unhandledRejection", rejected);
    }
  };
  const added = (event: string | symbol, listener: (...args: any[]) => void) => {
    if (event !== "unhandledRejection" || listener === rejected || installed) {
      return;
    }
    installed = true;
    process.on("unhandledRejection", rejected);
  };
  const removed = (event: string | symbol) => {
    if (event === "unhandledRejection") {
      synchronize();
    }
  };
  process.on("uncaughtExceptionMonitor", uncaught);
  process.on("warning", warning);
  process.on("newListener", added);
  process.on("removeListener", removed);
  synchronize();
  return () => {
    process.off("newListener", added);
    process.off("removeListener", removed);
    process.off("uncaughtExceptionMonitor", uncaught);
    process.off("warning", warning);
    process.off("unhandledRejection", rejected);
  };
}
