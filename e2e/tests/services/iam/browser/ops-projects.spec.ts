import {
  asOperator,
  failOperation,
  openOps,
  openOpsOrganization,
  opsOrigin,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-oppj",
    aspect: "happy-path",
    title: "a project shows its own hold and the state that it takes from its organization",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    const path = `/${project.name}/${project.name}`;
    await openOps(page, endpoints.databases.business, operator, "Admin", "/projects");
    const target = row(page, path);
    const dialog = page.getByRole("dialog");
    const hold = async (reason: string) => {
      await dialog.getByLabel(/^Reason/).fill(reason);
      await dialog.getByRole("button", { name: "Set hold", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    };
    await expect(target).toContainText("Active");
    await rowAction(page, target, "Set hold");
    await expect(dialog.getByText(/^Only this project is suspended\./)).toBeVisible();
    await hold("Project hold");
    await expect(target).toContainText("Operator hold");

    await rowAction(page, target, "Open organization");
    await expect(page).toHaveURL(/\/organizations\/[^/]+$/);
    await page.getByRole("button", { name: "Set hold", exact: true }).first().click();
    await hold("Organization hold");
    await page.goto(opsOrigin + "/projects");
    await expect(target).toContainText("Inherited");

    // The actions of a project stop while its organization waits for deletion.
    await query(
      endpoints.databases.business,
      `update iam.organization set lifecycle_state='PENDING_DELETION',request_id=gen_random_uuid(),
         cutoff_at=now(),purge_deadline_at=now()+interval '30 days' where name=$1`,
      [project.name],
    );
    await page.reload();
    await expect(target).toContainText("Pending deletion");
    await target.getByRole("button", { name: "Project actions" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Open organization"]);
  },
);

zaytraTest(
  {
    ui: "UI-oppg",
    aspect: "recovery",
    title: "a long project list is loaded in parts, also after a failure",
  },
  async ({ browser, page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    const added = await query(
      endpoints.databases.business,
      `insert into iam.project (id,organization_id,name,display_name)
       select gen_random_uuid(),o.id,o.name||'-'||n,'Copy '||n
       from iam.organization o, generate_series(1,110) n where o.name=$1 returning id`,
      [project.name],
    );
    expect(added).toHaveLength(110);
    await openOps(page, endpoints.databases.business, operator, "Support", "/profiles");
    const restore = await failOperation(page, "ProjectStates");
    await page.goto(opsOrigin + "/projects");
    await expect(page.getByTestId("error-state")).toBeVisible();
    await restore();
    await page.getByTestId("error-state-retry").click();
    const loaded = page.getByText(/^[0-9]+ projects loaded$/);
    const before = parseInt(await loaded.innerText(), 10);
    await page.getByRole("button", { name: "Load more", exact: true }).click();
    await expect.poll(async () => parseInt(await loaded.innerText(), 10)).toBeGreaterThan(before);

    await openOpsOrganization(page, project.name);
    const more = page.getByRole("button", { name: "Load more projects" });
    await more.click();
    await expect(more).toHaveCount(0);

    await asOperator({ browser, request, endpoints }, "Auditor", async (auditor) => {
      await auditor.goto(opsOrigin + "/projects");
      await auditor.getByRole("button", { name: "Project actions" }).first().click();
      await expect(auditor.getByRole("menuitem")).toHaveText(["Open organization"]);
    });
  },
);
