import { parseServiceEnv } from "../config/env.js";
import { HealthController } from "./health.controller.js";

describe("invitation-service health and env", () => {
  it("parses default environment safely", () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    expect(env.SERVICE_NAME).toBe("invitation-service");
    expect(env.PORT).toBe(4005);
  });

  it("requires DATABASE_URL in production", () => {
    expect(() => parseServiceEnv({ NODE_ENV: "production" })).toThrow(
      "DATABASE_URL is required in production for invitation-service",
    );
  });

  it("requires authorization and reference dependencies in production", () => {
    expect(() =>
      parseServiceEnv({
        NODE_ENV: "production",
        INVITATION_DATABASE_URL: "postgresql://localhost/test",
      }),
    ).toThrow("authorization and validation");
  });

  it("returns liveness and readiness status without leaking secrets", () => {
    const env = parseServiceEnv({ NODE_ENV: "test" });
    const controller = new HealthController(env);

    const live = controller.live();
    expect(live.status).toBe("ok");
    expect(live.service).toBe("invitation-service");

    const ready = controller.ready();
    expect(ready.status).toBe("ready");
    expect(ready.service).toBe("invitation-service");
    expect(ready.databaseConfigured).toBe(false);
  });
});
