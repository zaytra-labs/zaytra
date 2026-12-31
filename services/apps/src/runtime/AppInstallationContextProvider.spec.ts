import { describe, expect, it, jest } from "@jest/globals";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { AppInstallationContextRecord } from "../control-plane/installationContext.js";
import type { AppInstallationStore } from "../control-plane/AppInstallationStore.js";
import { DatabaseAppInstallationContextProvider } from "./AppInstallationContextProvider.js";

const project = { id: "p1", organizationId: "org1", name: "store", displayName: "Store" };
const installation: AppInstallationContextRecord = {
  id: "i1",
  appCode: "greeter",
  projectId: project.id,
  organizationId: project.organizationId,
  status: "ACTIVE",
  installedVersion: "1.0.0",
  targetVersion: null,
  configuration: {},
  grantedScopes: [],
};
const reference = { appCode: installation.appCode, installationId: installation.id };

function setup(record = installation) {
  const call = jest.fn(async (_action: string, _params: unknown) => ({ project }));
  const store = {
    findContextById: async () => record,
    findContextByProjectAndApp: async () => record,
  };
  const provider = new DatabaseAppInstallationContextProvider(
    store as unknown as AppInstallationStore,
    { call } as unknown as ServiceBroker,
  );
  return { provider, call };
}

describe("App installation context", () => {
  it("uses the installation directly for admission and callbacks by ID", async () => {
    const { provider, call } = setup();
    await expect(provider.resolveActiveById(reference)).resolves.toMatchObject(reference);
    await expect(provider.resolveServingById(reference)).resolves.toMatchObject(reference);
    expect(call).not.toHaveBeenCalled();
  });

  it("still rejects new work for a suspended installation", async () => {
    const { provider } = setup({ ...installation, status: "SUSPENDED" });
    await expect(provider.resolve(reference)).rejects.toMatchObject({
      code: "APP_INSTALLATION_NOT_SERVING",
    });
  });

  it("looks up the project once when only its name is known", async () => {
    const { provider, call } = setup();
    const context = await provider.resolveActive({
      appCode: installation.appCode,
      projectName: project.name,
    });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("iam.getProjectByName", { name: project.name });
    expect(context).toMatchObject({ ...reference, projectId: project.id });
  });
});
