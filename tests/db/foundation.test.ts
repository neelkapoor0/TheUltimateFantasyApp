import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, expectDbError, type TestDb } from "./harness";

let t: TestDb;
let alice: string; // first user: becomes admin
let bob: string;

beforeAll(async () => {
  t = await createTestDb();
  alice = await t.createUser("alice@example.test");
  bob = await t.createUser("bob@example.test");
});
afterAll(() => t.close());

const thisYear = new Date().getUTCFullYear();

describe("new users", () => {
  it("get a profile automatically", async () => {
    const { rows } = await t.db.query("select id from public.profiles order by created_at");
    expect(rows).toHaveLength(2);
  });

  it("makes only the first user the instance admin", async () => {
    const { rows } = await t.db.query<{ admin_user_id: string }>(
      "select admin_user_id from public.instance_settings",
    );
    expect(rows[0].admin_user_id).toBe(alice);
    expect(await t.asUser(alice, async (tx) => (await tx.query<{ a: boolean }>("select public.is_instance_admin() as a")).rows[0].a)).toBe(true);
    expect(await t.asUser(bob, async (tx) => (await tx.query<{ a: boolean }>("select public.is_instance_admin() as a")).rows[0].a)).toBe(false);
  });
});

describe("instance settings", () => {
  it("are readable while signed out (for the login page)", async () => {
    const rows = await t.asAnon(async (tx) => (await tx.query("select app_name from public.instance_settings")).rows);
    expect(rows).toHaveLength(1);
  });

  it("can be edited by the admin", async () => {
    await t.asUser(alice, (tx) => tx.query("update public.instance_settings set app_name = 'Sunday Squad'"));
    const { rows } = await t.db.query<{ app_name: string }>("select app_name from public.instance_settings");
    expect(rows[0].app_name).toBe("Sunday Squad");
  });

  it("silently ignore edits from non-admins (RLS filters the row)", async () => {
    await t.asUser(bob, (tx) => tx.query("update public.instance_settings set app_name = 'Hacked'"));
    const { rows } = await t.db.query<{ app_name: string }>("select app_name from public.instance_settings");
    expect(rows[0].app_name).toBe("Sunday Squad");
  });

  it("never let anyone change the admin through the API", async () => {
    await expectDbError(
      t.asUser(alice, (tx) => tx.query("update public.instance_settings set admin_user_id = $1", [bob])),
      /permission denied/,
    );
  });

  it("reject anonymous edits", async () => {
    await expectDbError(
      t.asAnon((tx) => tx.query("update public.instance_settings set app_name = 'x'")),
      /permission denied/,
    );
  });
});

describe("profiles", () => {
  it("are private to their owner (for now)", async () => {
    const rows = await t.asUser(bob, async (tx) => (await tx.query("select id from public.profiles")).rows);
    expect(rows).toEqual([{ id: bob }]);
  });

  it("are invisible to signed-out visitors", async () => {
    await expectDbError(t.asAnon((tx) => tx.query("select * from public.profiles")), /permission denied/);
  });

  it("can't have their birth year edited directly", async () => {
    await expectDbError(
      t.asUser(bob, (tx) => tx.query("update public.profiles set birth_year = 1990 where id = $1", [bob])),
      /permission denied/,
    );
  });

  it("can't be inserted or deleted by users", async () => {
    await expectDbError(
      t.asUser(bob, (tx) => tx.query("insert into public.profiles (id) values (gen_random_uuid())")),
      /permission denied/,
    );
    await expectDbError(t.asUser(bob, (tx) => tx.query("delete from public.profiles")), /permission denied/);
  });
});

describe("complete_onboarding (13+ age gate)", () => {
  const call = (uid: string, month: number, year: number, name = "Player One") =>
    t.asUser(uid, async (tx) =>
      (
        await tx.query<{ r: string }>(
          "select public.complete_onboarding($1, '🔥', '#ff0000', $2, $3, 'America/Los_Angeles') as r",
          [name, month, year],
        )
      ).rows[0].r,
    );

  it("rejects anyone who might be under 13 without saving anything", async () => {
    const kid = await t.createUser();
    expect(await call(kid, 1, thisYear - 12)).toBe("under_minimum_age");
    const { rows } = await t.db.query("select onboarded_at, birth_year from public.profiles where id = $1", [kid]);
    expect(rows[0]).toEqual({ onboarded_at: null, birth_year: null });
  });

  it("onboards a teen with quiet hours on by default", async () => {
    const teen = await t.createUser();
    expect(await call(teen, 1, thisYear - 15)).toBe("ok");
    const { rows } = await t.db.query(
      "select display_name, quiet_hours_start, quiet_hours_end from public.profiles where id = $1",
      [teen],
    );
    expect(rows[0]).toEqual({ display_name: "Player One", quiet_hours_start: 21, quiet_hours_end: 8 });
    const teenFlag = await t.asUser(teen, async (tx) => (await tx.query<{ v: boolean }>("select public.is_teen($1) as v", [teen])).rows[0].v);
    expect(teenFlag).toBe(true);
  });

  it("onboards an adult without quiet hours", async () => {
    expect(await call(bob, 1, 1990, "Bob")).toBe("ok");
    const { rows } = await t.db.query<{ quiet_hours_start: number | null }>("select quiet_hours_start from public.profiles where id = $1", [bob]);
    expect(rows[0].quiet_hours_start).toBeNull();
  });

  it("can only be done once, so birth year can't be changed later", async () => {
    await expectDbError(call(bob, 1, 2000, "Bob"), /already onboarded/);
  });

  it("validates the display name length", async () => {
    const u = await t.createUser();
    await expectDbError(call(u, 1, 1990, "X"), /check constraint/);
  });

  it("requires sign-in", async () => {
    await expectDbError(
      t.asAnon((tx) => tx.query("select public.complete_onboarding('Name', '', '', 1, 1990)")),
      /permission denied/,
    );
  });
});

describe("min_possible_age (SQL mirror of the TS rule)", () => {
  it("matches the TypeScript implementation's edge cases", async () => {
    const q = async (m: number, y: number, today: string) =>
      (await t.db.query<{ a: number }>("select public.min_possible_age($1, $2, $3::date) as a", [m, y, today])).rows[0].a;
    expect(await q(12, 2013, "2026-12-09")).toBe(12);
    expect(await q(12, 2013, "2027-01-01")).toBe(13);
    expect(await q(3, 2013, "2026-12-09")).toBe(13);
    expect(await q(6, 2010, "2026-02-01")).toBe(15);
  });
});
