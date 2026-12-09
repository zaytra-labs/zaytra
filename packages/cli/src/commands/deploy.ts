export async function deployGenerateCommand(options: {
  environment: string;
  config: string;
  overrides?: string;
}) {
  try {
    const { generateDeployment } = await import("../deploy/generate.js");
    const output = await generateDeployment(options);
    console.log(`Deployment bundle: ${output}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
