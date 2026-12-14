// Staff-only account management for the Camel Accelerator tracker: load roster, reset passwords,
// move and remove members. Runs with the service role; every action except the one-time bootstrap
// checks that the caller is signed-in staff first. Deployed with verify_jwt off because the bootstrap
// call comes from a signed-out page; the function checks the caller's session itself.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const BOOTSTRAP_EMAIL = "tim@timscales.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

function tempPassword() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = new Uint32Array(12);
  crypto.getRandomValues(b);
  const s = [...b].map((x) => a[x % a.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
const clean = (s: unknown) => String(s ?? "").trim();
const lower = (s: unknown) => clean(s).toLowerCase();

async function createAccount(email: string) {
  const password = tempPassword();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return { error: error.message };
  return { id: data.user!.id, password };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const action = body?.action;

  // One-time setup: only works while the program has no staff, and only for the owner's email.
  if (action === "bootstrap") {
    const { count } = await admin.from("members").select("*", { count: "exact", head: true }).eq("role", "staff");
    if ((count ?? 0) > 0) return json({ error: "Already set up. Ask program staff to add you on the Roster page." }, 403);
    if (lower(body.email) !== BOOTSTRAP_EMAIL) return json({ error: "Not allowed" }, 403);
    // Use the program if one exists; otherwise create one with a placeholder start date to edit in settings.
    let { data: cohort } = await admin.from("cohorts").select("*").maybeSingle();
    if (!cohort) {
      const { data, error: ce } = await admin.from("cohorts")
        .insert({ name: clean(body.cohort_name) || "Camel Accelerator 2027", start_date: body.start_date ?? "2027-02-04", weeks: body.weeks ?? 10 })
        .select().single();
      if (ce) return json({ error: ce.message }, 400);
      cohort = data;
    }
    const acct = await createAccount(BOOTSTRAP_EMAIL);
    if ("error" in acct) return json({ error: acct.error }, 400);
    const { error: me } = await admin.from("members").insert({
      user_id: acct.id, cohort_id: cohort.id, role: "staff", email: BOOTSTRAP_EMAIL, name: clean(body.name),
    });
    if (me) return json({ error: me.message }, 400);
    return json({ cohort_id: cohort.id, email: BOOTSTRAP_EMAIL, password: acct.password });
  }

  // Everything else: caller must be signed-in staff.
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const asCaller = createClient(URL, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: u } = await asCaller.auth.getUser(token);
  if (!u?.user) return json({ error: "Sign in first" }, 401);
  const { data: me } = await admin.from("members").select("*").eq("user_id", u.user.id).maybeSingle();
  if (!me || me.role !== "staff") return json({ error: "Program staff only" }, 403);
  const cohort = me.cohort_id;

  if (action === "load_roster") {
    // rows: [{ email, name, company, role? }]  role defaults to founder; staff need no company
    const rows: any[] = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length || rows.length > 300) return json({ error: "Send 1–300 rows" }, 400);
    const { data: teams } = await admin.from("teams").select("id,name").eq("cohort_id", cohort);
    const teamId = new Map((teams ?? []).map((t: any) => [t.name.toLowerCase(), t.id]));
    const results: any[] = [];
    for (const r of rows) {
      const email = lower(r.email), name = clean(r.name), team = clean(r.company ?? r.team);
      const role = r.role === "staff" ? "staff" : "founder";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { results.push({ email, status: "error", error: "Invalid email" }); continue; }
      if (role === "founder" && !team) { results.push({ email, status: "error", error: "Company is required" }); continue; }
      let tid: string | null = null;
      if (role === "founder") {
        tid = teamId.get(team.toLowerCase()) ?? null;
        if (!tid) {
          const { data: t, error } = await admin.from("teams").insert({ cohort_id: cohort, name: team }).select("id").single();
          if (error) { results.push({ email, status: "error", error: error.message }); continue; }
          tid = t.id; teamId.set(team.toLowerCase(), tid);
        }
      }
      const { data: existing } = await admin.from("members").select("user_id,team_id").eq("cohort_id", cohort).eq("email", email).maybeSingle(); // emails are stored lowercase; eq avoids ilike treating _ as a wildcard
      if (existing) {
        if (role === "founder" && existing.team_id !== tid) {
          await admin.from("members").update({ team_id: tid, name: name || undefined }).eq("user_id", existing.user_id);
          results.push({ email, status: "moved", team });
        } else results.push({ email, status: "exists", team });
        continue;
      }
      const acct = await createAccount(email);
      if ("error" in acct) { results.push({ email, status: "error", error: acct.error }); continue; }
      const { error } = await admin.from("members").insert({ user_id: acct.id, cohort_id: cohort, team_id: tid, role, email, name });
      if (error) { await admin.auth.admin.deleteUser(acct.id); results.push({ email, status: "error", error: error.message }); continue; }
      results.push({ email, name, team, role, status: "created", password: acct.password });
    }
    return json({ results });
  }

  // Target must be in the caller's cohort.
  const target = clean(body.user_id);
  const { data: tm } = await admin.from("members").select("*").eq("user_id", target).maybeSingle();
  if (!tm || tm.cohort_id !== cohort) return json({ error: "Not in your program" }, 404);

  if (action === "reset_password") {
    const password = tempPassword();
    const { error } = await admin.auth.admin.updateUserById(target, { password });
    if (error) return json({ error: error.message }, 400);
    await admin.from("members").update({ must_change_password: true }).eq("user_id", target);
    return json({ email: tm.email, password });
  }

  if (action === "remove_member") {
    if (target === u.user.id) return json({ error: "You can't remove yourself" }, 400);
    const { error } = await admin.auth.admin.deleteUser(target);
    if (error) return json({ error: error.message }, 400);
    return json({ removed: tm.email });
  }

  if (action === "move_member") {
    const { data: t } = await admin.from("teams").select("id").eq("id", clean(body.team_id)).eq("cohort_id", cohort).maybeSingle();
    if (!t) return json({ error: "No such company" }, 404);
    await admin.from("members").update({ team_id: t.id }).eq("user_id", target);
    return json({ moved: tm.email });
  }

  return json({ error: "Unknown action" }, 400);
});
