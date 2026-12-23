import { Card, CardContent } from "zaytra/admin";
import { Workspace } from "./workspace";
import { money, Stat } from "./shared";

export default function Summary() {
  return (
    <Workspace>
      {(value) => (
        <Card>
          <CardContent>
            <Stat
              title={(value.profile ?? "Pending") + " · Balance due"}
              value={money(value.balanceMinor)}
            />
          </CardContent>
        </Card>
      )}
    </Workspace>
  );
}
