import {
  ChevronLeft,
  ChevronRight,
  Download,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Settings,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import GroupBoard from "@/components/GroupBoard";
import GroupTable from "@/components/GroupTable";
import GroupWeek from "@/components/GroupWeek";
import { Guide } from "@/components/guide";
import { InstallTip } from "@/components/InstallTip";
import { ImagePicker, Thumb } from "@/components/images";
import { groupDeep } from "@/components/theme";
import { audienceStrings, fill, inputClass, type Strings } from "@/components/ui";
import { ApiError, fetchSession, fetchSummaries, type Session, sendOp } from "@/lib/api";
import { getSignOutUrl } from "@/lib/auth";
import { downloadBackup } from "@/lib/backup";
import { ERROR_EVENT, type ErrorKind, NOTICE_EVENT, reportError, reportSaved } from "@/lib/errors";
import { newId } from "@/lib/id";
import { applyOp, type Op, reloadsAfter } from "@/lib/ops";
import {
  type Audience,
  canRemoveSupervisor,
  type Data,
  type Group,
  type GroupHealth,
  type GroupStatus,
  groupHealth,
  groupMembers,
  hasInitiativeNamed,
  type Initiative,
  type InitiativeSummary,
  initiativeGroups,
  type Person,
  personName,
  tableSentOn,
} from "@/lib/store";
import { addDays, dateValue, dayView, weekStart, wirdDate } from "@/lib/wird";
import { cn } from "@/utils/cn";

const DEV_EMAIL_COOKIE = "wird_dev_email";

type Route =
  | { view: "home" }
  | { view: "admin" }
  | { view: "group" | "table" | "week"; groupId: string };

function parseHash(hash: string): Route {
  if (hash === "#/admin") return { view: "admin" };
  const m = hash.match(/^#\/g\/([^/]+)(?:\/(table|week))?$/);
  if (!m) return { view: "home" };
  const view = m[2] === "table" || m[2] === "week" ? m[2] : "group";
  return { view, groupId: decodeURIComponent(m[1]) };
}

function go(route: Route) {
  location.hash =
    route.view === "home"
      ? ""
      : route.view === "admin"
        ? "#/admin"
        : `#/g/${route.groupId}${route.view === "group" ? "" : `/${route.view}`}`;
}

function setDevEmail(email: string, next?: string) {
  // biome-ignore lint/suspicious/noDocumentCookie: dev-only switch; the Cookie Store API is missing in Firefox and on plain http
  document.cookie = email
    ? `${DEV_EMAIL_COOKIE}=${encodeURIComponent(email)}; path=/; SameSite=Lax`
    : `${DEV_EMAIL_COOKIE}=; path=/; max-age=0`;
  if (next) location.href = next;
  else location.reload();
}

/** Marks the return from signing out, so the sign-in screen says «في أمان الله» */
const BYE_PARAM = "bye";

function signOut() {
  const back = `${location.origin}/?${BYE_PARAM}=1`;
  if (import.meta.env.DEV) setDevEmail("", back);
  else location.href = getSignOutUrl(back);
}

/** Changes that earn a thank-you once saved: settings and members, not the daily readings */
const THANKED = new Set<Op["type"]>([
  "memberAdd",
  "memberUpdate",
  "groupSave",
  "initiativeRename",
  "imageSet",
  "supervisorAdd",
  "managerEdit",
  "followStartAll",
  "profileRename",
  "groupSettings",
]);

/** The manager field: nobody, someone already in the initiative, or someone new by email */
interface GroupForm {
  id?: string;
  name: string;
  manager: string; // "" for nobody, a person id, or NEW_MANAGER
  // The current manager: shown ("view"), her details edited ("details"), or another picked ("change")
  managerMode: "view" | "details" | "change";
  newName: string;
  newEmail: string;
  audience: Audience;
}

const NEW_MANAGER = "new";

const AUDIENCES: Audience[] = ["girls", "boys"];

/** Local development only: pretend to be any supervisor or manager email */
function DevSwitch({ t, emails }: { t: Strings; emails: string[] }) {
  const current = document.cookie.match(/(?:^|; )wird_dev_email=([^;]*)/)?.[1];
  const [email, setEmail] = useState(current ? decodeURIComponent(current) : "");
  return (
    <form
      className="mb-6 rounded-xl border border-dashed border-amber-300 bg-amber-50 p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        setDevEmail(email.trim().toLowerCase());
      }}
    >
      <label className="flex items-center gap-2">
        <span className="shrink-0 font-medium text-amber-900">{t["dev.acting_as"]}</span>
        <input
          list="dev-emails"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
          dir="ltr"
          className={cn(inputClass, "py-1.5")}
        />
        <datalist id="dev-emails">
          {emails.map((e) => (
            <option key={e} value={e} />
          ))}
        </datalist>
        <button type="submit" className="btn-secondary shrink-0 !px-3 !py-1.5 text-sm">
          {t["dev.switch"]}
        </button>
      </label>
      <p className="mt-1 text-xs text-amber-800">{t["dev.note"]}</p>
    </form>
  );
}

/** «حسابي»: her own display name, shown everywhere in the app */
function Account({
  t,
  me,
  apply,
  onClose,
}: {
  t: Strings;
  me: Data["me"];
  apply: (op: Op) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(me.name);

  function save(e: { preventDefault(): void }) {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    if (value !== me.name) apply({ type: "profileRename", name: value });
    onClose();
  }

  return (
    <form onSubmit={save} className="card space-y-3" aria-labelledby="account-title">
      <h2 id="account-title" className="text-lg font-semibold">
        {t["account.title"]}
      </h2>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t["account.name"]}</span>
        <input
          required
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={inputClass}
        />
      </label>
      <p className="text-xs text-stone-500">{t["account.name_hint"]}</p>
      <p className="text-xs text-stone-500" dir="ltr">
        {me.email}
      </p>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary flex-1">
          {t["common.save"]}
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          {t["common.cancel"]}
        </button>
      </div>
    </form>
  );
}

function Home({
  t,
  data,
  apply,
  today,
}: {
  t: Strings;
  data: Data;
  apply: (op: Op) => void;
  today: string;
}) {
  const [creating, setCreating] = useState(false);
  const [account, setAccount] = useState(false);
  const { me } = data;

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-2 text-sm text-stone-600">
        <span className="min-w-0 truncate">
          {fill(t["home.greeting"], { name: me.name })}
          {me.admin && ` · ${t["role.admin"]}`}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          {me.admin && (
            <a href="#/admin" className="inline-flex items-center gap-1 hover:text-slate-900">
              <Settings className="h-4 w-4" aria-hidden="true" />
              {t["admin.link"]}
            </a>
          )}
          <button
            type="button"
            onClick={() => setAccount(!account)}
            aria-expanded={account}
            className="inline-flex items-center gap-1 hover:text-slate-900"
          >
            <UserRound className="h-4 w-4" aria-hidden="true" />
            {t["account.link"]}
          </button>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            {t["auth.sign_out"]}
          </button>
        </span>
      </div>

      {account && <Account t={t} me={me} apply={apply} onClose={() => setAccount(false)} />}

      <InstallTip t={t} />

      {data.initiatives.length === 0 ? (
        <CreateInitiative t={t} data={data} apply={apply} first />
      ) : (
        data.initiatives.map((i) => (
          <InitiativeSection
            key={i.id}
            t={t}
            data={data}
            apply={apply}
            initiative={i}
            today={today}
          />
        ))
      )}

      {data.initiatives.length > 0 &&
        me.canCreate &&
        (creating ? (
          <CreateInitiative t={t} data={data} apply={apply} onCancel={() => setCreating(false)} />
        ) : (
          <button type="button" className="btn-secondary w-full" onClick={() => setCreating(true)}>
            <Plus className="h-5 w-5" aria-hidden="true" />
            {t["initiative.new"]}
          </button>
        ))}
    </div>
  );
}

/** Open sign-up: anyone signed in can start an initiative and becomes its supervisor */
function CreateInitiative({
  t,
  data,
  apply,
  first,
  onCancel,
}: {
  t: Strings;
  data: Data;
  apply: (op: Op) => void;
  first?: boolean;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("");
  const taken = name.trim() !== "" && hasInitiativeNamed(data, name);

  function create(e: { preventDefault(): void }) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || taken) return;
    apply({ type: "initiativeCreate", id: newId(), name: trimmed });
    setName("");
    onCancel?.();
  }

  return (
    <form onSubmit={create} className="card space-y-4">
      {first && <p className="text-sm font-semibold text-hasanat">{t["initiative.bismillah"]}</p>}
      <h1 className={cn("font-bold text-slate-900", first ? "text-2xl" : "text-lg")}>
        {t["initiative.create_title"]}
      </h1>
      {first && <p className="text-stone-600">{t["initiative.create_intro"]}</p>}
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t["initiative.name"]}</span>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t["initiative.name_placeholder"]}
          aria-invalid={taken}
          className={inputClass}
        />
        {taken && <span className="block text-sm text-red-700">{t["error.name_taken"]}</span>}
      </label>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary flex-1">
          {t["initiative.create"]}
        </button>
        {onCancel && (
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {t["common.cancel"]}
          </button>
        )}
      </div>
      {first && (
        <p className="text-xs text-stone-500">
          {t["initiative.invited_hint"]}{" "}
          <span dir="ltr" className="font-medium">
            {data.me.email}
          </span>
        </p>
      )}
    </form>
  );
}

function InitiativeSection({
  t,
  data,
  apply,
  initiative,
  today,
}: {
  t: Strings;
  data: Data;
  apply: (op: Op) => void;
  initiative: Initiative;
  today: string;
}) {
  const [groupForm, setGroupForm] = useState<GroupForm | null>(null);
  const groupFormKey = groupForm ? (groupForm.id ?? "new") : null;
  useEffect(() => {
    if (groupFormKey) {
      document
        .getElementById(`group-form-${initiative.id}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [groupFormKey, initiative.id]);
  const [renaming, setRenaming] = useState(false);
  const supervisor = initiative.role === "supervisor";
  const groups = initiativeGroups(data, initiative.id);
  // The dark circle behind a «بدون دائرة» image: today's colour of the initiative's (first) groups
  const dark = groupDeep({ audience: groups[0]?.audience ?? "girls" }, today);

  // People a supervisor can pick as a group's manager: this initiative's supervisors and managers
  const candidates: Person[] = data.people.filter(
    (p) => initiative.supervisorIds.includes(p.id) || groups.some((g) => g.managerId === p.id),
  );

  function edit(g: Group) {
    setGroupForm({
      id: g.id,
      name: g.name,
      manager: g.managerId ?? "",
      managerMode: g.managerId ? "view" : "change",
      newName: "",
      newEmail: "",
      audience: g.audience,
    });
  }

  function saveGroup(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!groupForm) return;
    const name = groupForm.name.trim();
    if (!name) return;
    let manager: { name: string; email: string } | null = null;
    if (groupForm.manager === NEW_MANAGER) {
      manager = {
        name: groupForm.newName.trim(),
        email: groupForm.newEmail.trim().toLowerCase(),
      };
      if (!manager.name || !manager.email) return;
    } else if (groupForm.manager) {
      const p = candidates.find((c) => c.id === groupForm.manager);
      if (p) manager = { name: p.name, email: p.email };
    }
    // Leaving the group without its manager: ask first
    const before = groups.find((g) => g.id === groupForm.id)?.managerId;
    if (before && !manager) {
      const who = personName(data, before) ?? "";
      if (!confirm(fill(t["managers.remove_confirm"], { name: who, groups: name }))) return;
    }
    apply({
      type: "groupSave",
      id: groupForm.id ?? newId(),
      initiativeId: initiative.id,
      name,
      manager,
      audience: groupForm.audience,
    });
    setGroupForm(null);
  }

  function removeGroup(g: Group) {
    if (!confirm(fill(t["groups.delete_confirm"], { name: g.name }))) return;
    apply({ type: "groupRemove", id: g.id });
    setGroupForm(null);
  }

  // The group's current manager, while the form shows her rather than the picker
  const editedGroup = groupForm ? groups.find((g) => g.id === groupForm.id) : undefined;
  const current = editedGroup?.managerId
    ? data.people.find((p) => p.id === editedGroup.managerId)
    : undefined;

  // Editing a group opens its settings in place of its card; a new group's form opens below
  const groupFormEl = groupForm && (
    <form
      id={`group-form-${initiative.id}`}
      onSubmit={saveGroup}
      className="card scroll-mt-4 space-y-4"
    >
      <h2 className="text-lg font-semibold">
        {groupForm.id ? t["groups.edit_title"] : t["groups.add"]}
      </h2>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t["groups.name"]}</span>
        <input
          required
          value={groupForm.name}
          onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
          className={inputClass}
        />
      </label>
      <div className="space-y-2">
        {groupForm.managerMode !== "change" && current && (
          <div className="space-y-2">
            <span className="block text-sm font-medium">{t["groups.manager"]}</span>
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
              <span className="block">{current.name}</span>
              <span className="block text-xs text-stone-500" dir="ltr">
                {current.email}
              </span>
            </p>
            {groupForm.managerMode === "details" ? (
              <ManagerEditor
                t={t}
                apply={apply}
                initiative={initiative}
                person={current}
                groups={groups.filter((g) => g.managerId === current.id)}
                // Saving reloads her groups, so the group form closes with it
                onClose={(saved) =>
                  saved ? setGroupForm(null) : setGroupForm({ ...groupForm, managerMode: "view" })
                }
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {!initiative.supervisorIds.includes(current.id) && (
                  <button
                    type="button"
                    className="btn-secondary !px-3 !py-1.5 text-sm"
                    onClick={() => setGroupForm({ ...groupForm, managerMode: "details" })}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t["managers.edit_details"]}
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary !px-3 !py-1.5 text-sm"
                  onClick={() => setGroupForm({ ...groupForm, managerMode: "change" })}
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {t["managers.change"]}
                </button>
              </div>
            )}
          </div>
        )}
        {(groupForm.managerMode === "change" || !current) && (
          <label className="block space-y-1">
            <span className="text-sm font-medium">{t["groups.manager"]}</span>
            <select
              value={groupForm.manager}
              onChange={(e) => setGroupForm({ ...groupForm, manager: e.target.value })}
              className={inputClass}
            >
              <option value="">{t["groups.no_manager"]}</option>
              {candidates.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === data.me.staffId ? `${p.name} (${t["staff.you"]})` : p.name}
                </option>
              ))}
              <option value={NEW_MANAGER}>{t["groups.manager_new"]}</option>
            </select>
          </label>
        )}
        {groupForm.managerMode === "change" && groupForm.manager === NEW_MANAGER && (
          <>
            <input
              required
              value={groupForm.newName}
              onChange={(e) => setGroupForm({ ...groupForm, newName: e.target.value })}
              placeholder={t["staff.name_placeholder"]}
              aria-label={t["staff.name_placeholder"]}
              className={inputClass}
            />
            <input
              required
              type="email"
              dir="ltr"
              value={groupForm.newEmail}
              onChange={(e) => setGroupForm({ ...groupForm, newEmail: e.target.value })}
              placeholder={t["staff.email_placeholder"]}
              aria-label={t["staff.email_placeholder"]}
              className={cn(inputClass, "text-end")}
            />
          </>
        )}
        <p className="text-xs text-stone-500">{t["groups.manager_hint"]}</p>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t["groups.audience"]}</legend>
        <div className="flex gap-2">
          {AUDIENCES.map((a) => (
            <label
              key={a}
              className={cn(
                "flex-1 cursor-pointer rounded-lg border px-3 py-2 text-center text-sm",
                groupForm.audience === a
                  ? "border-hasanat bg-hasanat/5 font-medium text-hasanat-dark"
                  : "border-stone-200 text-slate-700",
              )}
            >
              <input
                type="radio"
                name={`audience-${initiative.id}`}
                value={a}
                checked={groupForm.audience === a}
                onChange={() => setGroupForm({ ...groupForm, audience: a })}
                className="sr-only"
              />
              {t[`audience.${a}`]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary flex-1">
          {t["common.save"]}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setGroupForm(null)}>
          {t["common.cancel"]}
        </button>
        {groupForm.id && (
          <button
            type="button"
            className="btn-secondary w-full text-red-700"
            onClick={() => {
              const g = groups.find((x) => x.id === groupForm.id);
              if (g) removeGroup(g);
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t["groups.delete"]}
          </button>
        )}
      </div>
    </form>
  );

  return (
    <section className="space-y-3" aria-labelledby={`initiative-${initiative.id}`}>
      {renaming ? (
        <RenameForm
          t={t}
          name={initiative.name}
          label={t["initiative.name"]}
          taken={(name) => hasInitiativeNamed(data, name, initiative.id)}
          onSave={(name) => {
            apply({ type: "initiativeRename", id: initiative.id, name });
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <div className="flex items-center justify-between gap-2">
          <h1
            id={`initiative-${initiative.id}`}
            className="flex min-w-0 items-center gap-2 text-2xl font-bold text-slate-900"
          >
            <Thumb
              id={initiative.id}
              version={initiative.logo}
              plain={initiative.logoPlain}
              dark={dark}
              className="h-9 w-9"
            />
            <span className="truncate">{initiative.name}</span>
          </h1>
          <span className="flex shrink-0 items-center gap-1 text-sm text-stone-500">
            {t[`role.${initiative.role}`]}
            {supervisor && !initiative.suspended && (
              <button
                type="button"
                onClick={() => setRenaming(true)}
                aria-label={fill(t["initiative.rename"], { name: initiative.name })}
                className="rounded-lg p-2 text-stone-500 hover:bg-slate-50 hover:text-slate-700"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </span>
        </div>
      )}

      {initiative.suspended ? (
        <p className="card text-stone-600">{t["initiative.suspended"]}</p>
      ) : (
        <>
          {supervisor ? (
            <Guide
              t={t}
              id={initiative.id}
              empty={groups.length === 0}
              emptyText={t["groups.empty_supervisor"]}
              steps={[t["guide.step1"], t["guide.step2"], t["guide.step3"], t["guide.step4"]]}
            />
          ) : (
            groups.length === 0 && (
              <p className="card text-stone-600">{t["groups.empty_manager"]}</p>
            )
          )}
          {supervisor && (
            <ul className="space-y-2">
              {groups.map((g) =>
                groupForm?.id === g.id ? (
                  <li key={g.id}>{groupFormEl}</li>
                ) : (
                  <GroupCard
                    key={g.id}
                    t={t}
                    data={data}
                    group={g}
                    today={today}
                    onEdit={() => edit(g)}
                  />
                ),
              )}
            </ul>
          )}
          {supervisor && groups.length > 0 && <StatusLegend t={t} />}
          {!supervisor && (
            <ul className="space-y-2">
              {groups.map((g) => {
                const members = groupMembers(data, g.id);
                const done = members.filter((m) => dayView(m, data.records, today).record).length;
                return (
                  <li
                    key={g.id}
                    className="flex items-center gap-2 rounded-2xl border border-slate-100 bg-white"
                  >
                    <a href={`#/g/${g.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900">{g.name}</p>
                        <p className="text-sm text-stone-500">
                          {t[`audience.${g.audience}`]}
                          {" · "}
                          {personName(data, g.managerId) ?? t["groups.no_manager"]}
                          {" · "}
                          {fill(t["wird.progress"], { done, total: members.length })}
                        </p>
                      </div>
                      <ChevronLeft
                        className="h-5 w-5 shrink-0 text-stone-400 ltr:rotate-180"
                        aria-hidden="true"
                      />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}

          {supervisor && !groupForm && (
            <button
              type="button"
              className="btn-secondary w-full"
              onClick={() =>
                setGroupForm({
                  name: "",
                  manager: "",
                  managerMode: "change",
                  newName: "",
                  newEmail: "",
                  audience: "girls",
                })
              }
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
              {t["groups.add"]}
            </button>
          )}

          {supervisor && groupForm && !groupForm.id && groupFormEl}

          {supervisor && groups.length > 0 && (
            <SendsGrid t={t} data={data} groups={groups} today={today} />
          )}

          {supervisor && (
            <ManagersSection t={t} data={data} apply={apply} initiative={initiative} />
          )}

          {supervisor && (
            <SupervisorsSection t={t} data={data} apply={apply} initiative={initiative} />
          )}

          {supervisor && (
            <div className="card space-y-4 !p-4">
              <button
                type="button"
                className="btn-secondary w-full !py-2 text-sm"
                onClick={() => downloadBackup(t, data, groups, initiative.name, today)}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t["backup.initiative_button"]}
              </button>
              <ImagePicker
                t={t}
                id={initiative.id}
                version={initiative.logo}
                plain={initiative.logoPlain}
                dark={dark}
                label={t["image.initiative_label"]}
                apply={apply}
              />
              <FollowStartAll t={t} initiative={initiative} apply={apply} today={today} />
              <DeleteInitiative t={t} initiative={initiative} apply={apply} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

const STATUS_BAR: Record<GroupStatus, string> = {
  green: "bg-emerald-500",
  yellow: "bg-amber-400",
  red: "bg-red-500",
};

/** Why a card is yellow or red (it is always about sending the table); nothing for green */
function statusReason(t: Strings, h: GroupHealth): string | null {
  if (h.status === "green") return null;
  if (h.status === "yellow") return t["reason.not_today"];
  if (h.sentDaysAgo === null) return t["reason.never"];
  if (h.sentDaysAgo >= 3) {
    return fill(t[h.sentDaysAgo <= 10 ? "reason.days" : "reason.days_many"], { n: h.sentDaysAgo });
  }
  return t["reason.not_today"];
}

/** The same «تاريخ بدء المتابعة» for every group of the initiative at once */
function FollowStartAll({
  t,
  initiative,
  apply,
  today,
}: {
  t: Strings;
  initiative: Initiative;
  apply: (op: Op) => void;
  today: string;
}) {
  const [date, setDate] = useState(today);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!date || date > today) return;
        const shown = dateValue(date).toLocaleDateString("ar", { day: "numeric", month: "long" });
        if (!confirm(fill(t["settings.follow_start_all_confirm"], { date: shown }))) return;
        apply({ type: "followStartAll", initiativeId: initiative.id, date });
      }}
    >
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t["settings.follow_start_all"]}</span>
        <input
          type="date"
          required
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          className={inputClass}
        />
      </label>
      <button type="submit" className="btn-secondary w-full !py-2 text-sm">
        {t["settings.follow_start_all"]}
      </button>
    </form>
  );
}

/** What the card colours mean, under the cards */
function StatusLegend({ t }: { t: Strings }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-stone-600">
      {(["green", "yellow", "red"] as const).map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span
            className={cn("h-2.5 w-2.5 shrink-0 rounded-full", STATUS_BAR[s])}
            aria-hidden="true"
          />
          {t[`legend.${s}`]}
        </li>
      ))}
    </ul>
  );
}

/** «اليوم ✓», «آخر إرسال قبل 3 أيّام», or «لم يُرسَل الجدول بعد» */
function sentLabel(t: Strings, days: number | null): string {
  if (days === null) return t["sends.never"];
  if (days === 0) return t["sends.today"];
  if (days === 1) return t["sends.yesterday"];
  if (days === 2) return t["sends.two"];
  return fill(t[days <= 10 ? "sends.few" : "sends.many"], { n: days });
}

/** A supervisor's view of one group: how it is doing at a glance; tapping it opens the details */
function GroupCard({
  t,
  data,
  group,
  today,
  onEdit,
}: {
  t: Strings;
  data: Data;
  group: Group;
  today: string;
  onEdit: () => void;
}) {
  const h = groupHealth(data, group, today);
  const ta = audienceStrings(t, group.audience);
  const reason = statusReason(ta, h);
  return (
    <li className="flex items-stretch overflow-hidden rounded-2xl border border-slate-100 bg-white">
      <span className={cn("w-1.5 shrink-0", STATUS_BAR[h.status])} aria-hidden="true" />
      <a href={`#/g/${group.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate font-semibold text-slate-900">
            {group.name}
            <span className="sr-only">: {t[`status.${h.status}`]}</span>
          </p>
          <p className="truncate text-xs text-stone-500">
            {personName(data, group.managerId) ?? t["groups.no_manager"]}
          </p>
          <p className="text-sm text-slate-700">{fill(t["card.members"], { n: h.members })}</p>
          {/* Member activity, apart from the colour: a neutral bar filled by the share who read */}
          <p className="flex items-center gap-2 text-sm text-slate-700">
            <span>{fill(ta["card.active"], { n: h.active, total: h.members })}</span>
            <span
              className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-slate-200"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded-full bg-slate-500"
                style={{ width: `${h.members ? Math.round((h.active / h.members) * 100) : 0}%` }}
              />
            </span>
          </p>
          {/* A red card's reason already says how long no table was sent; before any send since
              the start date, the reason alone says it */}
          {h.status !== "red" && h.sentDaysAgo !== null && (
            <p
              className={cn(
                "text-sm font-medium",
                h.sentDaysAgo === 0 ? "text-emerald-700" : "text-amber-700",
              )}
            >
              {sentLabel(t, h.sentDaysAgo)}
            </p>
          )}
          {reason && (
            <p
              className={
                h.status === "red" ? "text-sm font-medium text-red-700" : "text-xs text-amber-800"
              }
            >
              {reason}
            </p>
          )}
        </div>
        <ChevronLeft
          className="h-5 w-5 shrink-0 text-stone-400 ltr:rotate-180"
          aria-hidden="true"
        />
      </a>
      <button
        type="button"
        onClick={onEdit}
        aria-label={fill(t["wird.edit"], { name: group.name })}
        className="me-2 self-center rounded-lg p-2 text-stone-500 hover:bg-slate-50 hover:text-slate-700"
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/** «إرسال الجدول»: one week at a time (the current week first), one row per group, ✓ or ✗ per day */
function SendsGrid({
  t,
  data,
  groups,
  today,
}: {
  t: Strings;
  data: Data;
  groups: Group[];
  today: string;
}) {
  const [weeksBack, setWeeksBack] = useState(0); // 0 = the current week
  const days = t["grid.days"].split("،");
  const short = (date: string) => {
    const d = dateValue(date);
    return `${d.getDate()}/${d.getMonth() + 1}`;
  };
  const start = addDays(weekStart(today), -7 * weeksBack);
  const arrow =
    "rounded-full border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-30";

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-slate-900">{t["grid.title"]}</h2>
      <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white">
        {/* Week arrows like the table's day arrows; no going past the current week */}
        <div className="flex items-center justify-center gap-3 px-3 pt-2">
          <button
            type="button"
            onClick={() => setWeeksBack(weeksBack + 1)}
            aria-label={t["week.prev"]}
            className={arrow}
          >
            <ChevronRight className="h-4 w-4 ltr:rotate-180" aria-hidden="true" />
          </button>
          <span
            className="min-w-24 text-center text-xs font-medium text-stone-600"
            aria-live="polite"
          >
            <bdi dir="ltr">
              {short(start)} – {short(addDays(start, 6))}
            </bdi>
          </span>
          <button
            type="button"
            onClick={() => setWeeksBack(weeksBack - 1)}
            disabled={weeksBack === 0}
            aria-label={t["week.next"]}
            className={arrow}
          >
            <ChevronLeft className="h-4 w-4 ltr:rotate-180" aria-hidden="true" />
          </button>
        </div>
        <table className="w-full min-w-[22rem] text-center text-sm">
          <thead>
            <tr className="text-xs text-stone-500">
              <th className="px-2 py-1.5 text-start font-medium">{t["groups.name"]}</th>
              {days.map((d) => (
                <th key={d} className="px-1 py-1.5 font-medium">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id} className="border-t border-slate-100">
                <th
                  scope="row"
                  className="max-w-[7rem] truncate px-2 py-1.5 text-start font-medium"
                >
                  {g.name}
                </th>
                {days.map((_, k) => {
                  const date = addDays(start, k);
                  const sent = tableSentOn(data, g.id, date);
                  // Empty: days ahead, days before «تاريخ بدء المتابعة», and today until it is sent
                  // (✗ only once the day has passed at 5 AM)
                  if (date > today || date < g.followStart || (date === today && !sent)) {
                    return <td key={date} className="px-1 py-1.5 text-stone-300" />;
                  }
                  return (
                    <td
                      key={date}
                      className={cn(
                        "px-1 py-1.5 font-semibold",
                        sent ? "text-emerald-600" : "text-red-400",
                      )}
                    >
                      <span aria-hidden="true">{sent ? "✓" : "✗"}</span>
                      <span className="sr-only">{sent ? t["grid.sent"] : t["grid.not_sent"]}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A supervisor deletes her initiative: she types its name to confirm */
function DeleteInitiative({
  t,
  initiative,
  apply,
}: {
  t: Strings;
  initiative: Initiative;
  apply: (op: Op) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  if (typed === null) {
    return (
      <button
        type="button"
        className="btn-secondary w-full !py-2 text-sm text-red-700"
        onClick={() => setTyped("")}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        {t["initiative.delete"]}
      </button>
    );
  }
  const matches = typed.trim() === initiative.name;
  return (
    <form
      className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (matches) apply({ type: "initiativeDelete", id: initiative.id, name: initiative.name });
      }}
    >
      <p className="text-sm font-medium text-red-800">
        {fill(t["admin.delete_title"], { name: initiative.name })}
      </p>
      <label className="block space-y-1 text-sm text-red-800">
        <span>{t["admin.delete_warning"]}</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className={inputClass}
          autoComplete="off"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!matches}
          className="btn-primary flex-1 !bg-red-700 disabled:opacity-50"
        >
          {t["admin.delete_confirm"]}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setTyped(null)}>
          {t["common.cancel"]}
        </button>
      </div>
    </form>
  );
}

/** An initiative's supervisors, with a form to add one by email */
/**
 * A manager's name and email, for all her groups in this initiative (a supervisor's own page).
 * A new email moves her groups to that address; removing her leaves them without a manager.
 */
function ManagerEditor({
  t,
  apply,
  initiative,
  person,
  groups,
  onClose,
}: {
  t: Strings;
  apply: (op: Op) => void;
  initiative: Initiative;
  person: Person;
  groups: Group[];
  onClose: (saved: boolean) => void;
}) {
  const [name, setName] = useState(person.name);
  const [email, setEmail] = useState(person.email);
  const newEmail = email.trim().toLowerCase();
  const emailChanged = newEmail !== "" && newEmail !== person.email;
  const groupNames = groups.map((g) => g.name).join("، ");

  function save() {
    const value = name.trim();
    if (!value || !newEmail) return;
    if (value === person.name && !emailChanged) return onClose(false);
    apply({
      type: "managerEdit",
      initiativeId: initiative.id,
      personId: person.id,
      name: value,
      email: newEmail,
    });
    onClose(true);
  }

  function remove() {
    if (!confirm(fill(t["managers.remove_confirm"], { name: person.name, groups: groupNames })))
      return;
    apply({ type: "managerRemove", initiativeId: initiative.id, personId: person.id });
    onClose(true);
  }

  // Not a <form>: it also opens inside the group's form, so Enter saves from each field
  const onEnter = (e: { key: string; preventDefault(): void }) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
  };
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3">
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t["form.name"]}</span>
        <input
          required
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onEnter}
          className={inputClass}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">{t["managers.email"]}</span>
        <input
          required
          type="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={onEnter}
          className={cn(inputClass, "text-end")}
        />
      </label>
      {emailChanged && <p className="text-xs text-amber-800">{t["managers.email_warning"]}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary flex-1" onClick={save}>
          {t["common.save"]}
        </button>
        <button type="button" className="btn-secondary" onClick={() => onClose(false)}>
          {t["common.cancel"]}
        </button>
        <button type="button" className="btn-secondary text-red-700" onClick={remove}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {groups.length > 1 ? t["managers.remove_many"] : t["managers.remove"]}
        </button>
      </div>
    </div>
  );
}

/** «المسؤولون/ات»: everyone who manages a group in the initiative, for its supervisors */
function ManagersSection({
  t,
  data,
  apply,
  initiative,
}: {
  t: Strings;
  data: Data;
  apply: (op: Op) => void;
  initiative: Initiative;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const groups = initiativeGroups(data, initiative.id);
  const managers = data.people
    .map((p) => ({ p, own: groups.filter((g) => g.managerId === p.id) }))
    .filter(({ own }) => own.length > 0);

  function removeSupervisor(p: Person, own: Group[]) {
    const names = own.map((g) => g.name).join("، ");
    if (!confirm(fill(t["managers.remove_confirm"], { name: p.name, groups: names }))) return;
    apply({ type: "managerRemove", initiativeId: initiative.id, personId: p.id });
  }

  return (
    <div className="space-y-3 pt-2">
      <h2 className="text-lg font-semibold text-slate-900">{t["managers.title"]}</h2>
      {managers.length === 0 ? (
        <p className="text-sm text-stone-600">{t["managers.empty"]}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white">
          {managers.map(({ p, own }) => {
            // A supervisor of this initiative: her details are kept in the supervisors' section
            const locked = initiative.supervisorIds.includes(p.id);
            return (
              <li key={p.id} className="space-y-2 px-4 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate">{p.name}</span>
                    <span className="block truncate text-xs text-stone-500" dir="ltr">
                      {p.email}
                    </span>
                    <span className="block text-xs text-stone-600">
                      {fill(t["managers.groups"], { groups: own.map((g) => g.name).join("، ") })}
                    </span>
                    {locked && (
                      <span className="block text-xs text-stone-500">
                        {p.id === data.me.staffId ? t["staff.you"] : t["managers.is_supervisor"]}
                      </span>
                    )}
                    {!p.linked && (
                      <span className="block text-xs text-amber-700">
                        {t["staff.not_signed_in"]}
                      </span>
                    )}
                  </span>
                  {locked ? (
                    <button
                      type="button"
                      className="btn-secondary shrink-0 !px-3 !py-1.5 text-sm text-red-700"
                      onClick={() => removeSupervisor(p, own)}
                    >
                      {own.length > 1 ? t["managers.remove_many"] : t["managers.remove"]}
                    </button>
                  ) : (
                    editing !== p.id && (
                      <button
                        type="button"
                        className="btn-secondary shrink-0 !px-3 !py-1.5 text-sm"
                        onClick={() => setEditing(p.id)}
                        aria-label={fill(t["wird.edit"], { name: p.name })}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        {t["managers.edit"]}
                      </button>
                    )
                  )}
                </div>
                {editing === p.id && (
                  <ManagerEditor
                    t={t}
                    apply={apply}
                    initiative={initiative}
                    person={p}
                    groups={own}
                    onClose={() => setEditing(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SupervisorsSection({
  t,
  data,
  apply,
  initiative,
}: {
  t: Strings;
  data: Data;
  apply: (op: Op) => void;
  initiative: Initiative;
}) {
  const [form, setForm] = useState({ name: "", email: "" });
  const people = initiative.supervisorIds
    .map((id) => data.people.find((p) => p.id === id))
    .filter((p): p is Person => Boolean(p));

  function add(e: { preventDefault(): void }) {
    e.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    if (!name || !email) return;
    if (people.some((p) => p.email === email)) {
      reportError("email_taken", new Error(email));
      return;
    }
    apply({ type: "supervisorAdd", initiativeId: initiative.id, name, email });
    setForm({ name: "", email: "" });
  }

  function remove(p: Person) {
    const message =
      p.id === data.me.staffId
        ? t["supervisors.delete_self_confirm"]
        : fill(t["supervisors.delete_confirm"], { name: p.name });
    if (!confirm(message)) return;
    apply({ type: "supervisorRemove", initiativeId: initiative.id, personId: p.id });
  }

  return (
    <div className="space-y-3 pt-2">
      <h2 className="text-lg font-semibold text-slate-900">{t["supervisors.title"]}</h2>
      <p className="text-sm text-stone-600">{t["supervisors.hint"]}</p>
      <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-white">
        {people.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2">
            <span className="min-w-0">
              <span className="block truncate">{p.name}</span>
              <span className="block truncate text-xs text-stone-500" dir="ltr">
                {p.email}
              </span>
              {p.id === data.me.staffId && (
                <span className="block text-xs text-stone-500">{t["staff.you"]}</span>
              )}
              {!p.linked && (
                <span className="block text-xs text-amber-700">{t["staff.not_signed_in"]}</span>
              )}
            </span>
            {canRemoveSupervisor(initiative) && (
              <button
                type="button"
                onClick={() => remove(p)}
                aria-label={fill(t["staff.delete"], { name: p.name })}
                className="rounded-lg p-2 text-stone-500 hover:bg-slate-50 hover:text-red-700"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="card space-y-3 !p-4">
        <input
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder={t["staff.name_placeholder"]}
          aria-label={t["staff.name_placeholder"]}
          className={inputClass}
        />
        <input
          required
          type="email"
          dir="ltr"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder={t["staff.email_placeholder"]}
          aria-label={t["staff.email_placeholder"]}
          className={cn(inputClass, "text-end")}
        />
        <p className="text-xs text-stone-500">{t["staff.email_hint"]}</p>
        <button type="submit" className="btn-secondary w-full">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          {t["supervisors.add"]}
        </button>
      </form>
    </div>
  );
}

/** A one-field form to rename an initiative */
function RenameForm({
  t,
  name,
  label,
  onSave,
  onCancel,
  taken,
}: {
  t: Strings;
  name: string;
  label: string;
  onSave: (name: string) => void;
  onCancel: () => void;
  taken?: (name: string) => boolean; // she already has an initiative with this name
}) {
  const [value, setValue] = useState(name);
  const isTaken = value.trim() !== "" && value.trim() !== name && (taken?.(value) ?? false);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = value.trim();
        if (isTaken) return;
        if (trimmed && trimmed !== name) onSave(trimmed);
        else onCancel();
      }}
    >
      <label className="block min-w-0 flex-1 space-y-1">
        <span className="text-sm font-medium">{label}</span>
        <input
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={isTaken}
          className={inputClass}
        />
        {isTaken && <span className="block text-sm text-red-700">{t["error.name_taken"]}</span>}
      </label>
      <button type="submit" className="btn-primary">
        {t["common.save"]}
      </button>
      <button type="button" className="btn-secondary" onClick={onCancel}>
        {t["common.cancel"]}
      </button>
    </form>
  );
}

/** App admins: every initiative's name, supervisors and counts, with rename, suspend and delete */
function AdminPage({
  t,
  onBack,
  onChanged,
}: {
  t: Strings;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [list, setList] = useState<InitiativeSummary[] | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; typed: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchSummaries()
      .then(setList)
      .catch((error) => reportError("load", error));
  }, []);

  useEffect(load, [load]);

  async function send(op: Op) {
    try {
      await sendOp(op);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      reportError(status === 403 ? "forbidden" : status === 409 ? "name_taken" : "save", error);
    }
    setDeleting(null);
    setRenaming(null);
    load();
    // She may supervise the initiative too, so her own view can change
    onChanged();
  }

  function toggle(i: InitiativeSummary) {
    const key = i.suspended ? "admin.resume_confirm" : "admin.suspend_confirm";
    if (!confirm(fill(t[key], { name: i.name }))) return;
    send({ type: "initiativeSuspend", id: i.id, suspended: !i.suspended });
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-stone-600 hover:text-slate-900"
      >
        <ChevronLeft className="h-4 w-4 rotate-180 ltr:rotate-0" aria-hidden="true" />
        {t["common.back"]}
      </button>
      <h1 className="text-2xl font-bold text-slate-900">{t["admin.title"]}</h1>
      <p className="text-sm text-stone-600">{t["admin.intro"]}</p>
      {!list && <p className="text-stone-500">{t["common.loading"]}</p>}
      {list?.length === 0 && <p className="card text-stone-600">{t["admin.empty"]}</p>}
      <ul className="space-y-3">
        {list?.map((i) => (
          <li key={i.id} className="card space-y-3 !p-4">
            {renaming === i.id ? (
              <RenameForm
                t={t}
                name={i.name}
                label={t["initiative.name"]}
                onSave={(name) => send({ type: "initiativeRename", id: i.id, name })}
                onCancel={() => setRenaming(null)}
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 truncate text-lg font-semibold text-slate-900">{i.name}</h2>
                <span className="flex shrink-0 items-center gap-1">
                  {i.suspended && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      {t["admin.suspended"]}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setRenaming(i.id)}
                    aria-label={fill(t["initiative.rename"], { name: i.name })}
                    title={t["admin.rename"]}
                    className="rounded-lg p-2 text-stone-500 hover:bg-slate-50 hover:text-slate-700"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            )}
            <p className="text-sm text-stone-600">
              {fill(t["admin.groups"], { n: i.groups })}
              {" · "}
              {fill(t["admin.members"], { n: i.members })}
            </p>
            <div className="text-sm">
              <p className="font-medium text-slate-700">{t["supervisors.title"]}</p>
              <ul className="mt-1 space-y-1">
                {i.supervisors.map((s) => (
                  <li key={s.email} className="text-stone-600">
                    {s.name}{" "}
                    <span dir="ltr" className="text-xs text-stone-500">
                      {s.email}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {deleting?.id === i.id ? (
              <form
                className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (deleting.typed.trim() !== i.name) return;
                  send({ type: "initiativeDelete", id: i.id, name: i.name });
                }}
              >
                <p className="text-sm font-medium text-red-800">
                  {fill(t["admin.delete_title"], { name: i.name })}
                </p>
                <label className="block space-y-1 text-sm text-red-800">
                  <span>{t["admin.delete_warning"]}</span>
                  <input
                    value={deleting.typed}
                    onChange={(e) => setDeleting({ id: i.id, typed: e.target.value })}
                    className={inputClass}
                    autoComplete="off"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={deleting.typed.trim() !== i.name}
                    className="btn-primary flex-1 !bg-red-700 disabled:opacity-50"
                  >
                    {t["admin.delete_confirm"]}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setDeleting(null)}>
                    {t["common.cancel"]}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex gap-2">
                <button type="button" className="btn-secondary flex-1" onClick={() => toggle(i)}>
                  {i.suspended ? t["admin.resume"] : t["admin.suspend"]}
                </button>
                <button
                  type="button"
                  className="btn-secondary text-red-700"
                  onClick={() => setDeleting({ id: i.id, typed: "" })}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {t["admin.delete"]}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Screens({ t }: { t: Strings }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [route, setRoute] = useState<Route>({ view: "home" });
  const [today, setToday] = useState(() => wirdDate());
  const [bye] = useState(() => new URLSearchParams(location.search).has(BYE_PARAM));

  const reload = useCallback(() => {
    fetchSession()
      .then((s) => {
        setSession(s);
        setLoadFailed(false);
      })
      .catch((error) => {
        reportError("load", error);
        setLoadFailed(true);
      });
  }, []);

  useEffect(() => {
    reload();
    setRoute(parseHash(location.hash));
    // The farewell shows once; keep the address clean
    if (new URLSearchParams(location.search).has(BYE_PARAM)) {
      history.replaceState(null, "", location.pathname + location.hash);
    }
    const onHash = () => setRoute(parseHash(location.hash));
    // Pick up changes made on other phones when she comes back to the app
    const onVisible = () => document.visibilityState === "visible" && reload();
    window.addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", onVisible);
    // Keep "today" right if the page stays open across the day boundary
    const id = window.setInterval(() => setToday(wirdDate()), 60_000);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(id);
    };
  }, [reload]);

  /**
   * Daily changes show at once, then save; changes to initiatives, groups and supervisors save first,
   * then reload what she can see now. On failure report it and reload the saved state.
   */
  const apply = useCallback(
    (op: Op) => {
      setSession((s) => (s?.kind === "ready" ? { ...s, data: applyOp(s.data, op) } : s));
      sendOp(op)
        .then(() => {
          if (THANKED.has(op.type)) reportSaved();
          if (reloadsAfter(op)) reload();
        })
        .catch((error) => {
          const status = error instanceof ApiError ? error.status : 0;
          if (
            status === 409 &&
            (op.type === "initiativeCreate" || op.type === "initiativeRename")
          ) {
            reportError("name_taken", error);
          } else if (status === 409) reportError("email_taken", error);
          else if (status === 403) reportError("forbidden", error);
          else if (status === 429) reportError("limit", error);
          else if (status === 400 && op.type === "imageSet") reportError("image", error);
          else reportError("save", error);
          reload();
        });
    },
    [reload],
  );

  const dev = import.meta.env.DEV && session?.dev ? <DevSwitch t={t} emails={session.dev} /> : null;

  if (!session) {
    return loadFailed ? (
      <div className="card space-y-3 text-center">
        <p className="text-stone-600">{t["error.load"]}</p>
        <button type="button" className="btn-secondary" onClick={reload}>
          {t["common.retry"]}
        </button>
      </div>
    ) : (
      <p className="text-stone-500">{t["common.loading"]}</p>
    );
  }

  if (session.kind === "signed_out") {
    return (
      <>
        {dev}
        <div className="card space-y-4 text-center">
          {bye && <p className="font-semibold text-hasanat">{t["auth.goodbye"]}</p>}
          <h1 className="text-2xl font-bold text-slate-900">{t["auth.title"]}</h1>
          <p className="text-stone-600">{t["auth.intro"]}</p>
          {!import.meta.env.DEV && (
            <a href={session.signInUrl} className="btn-primary">
              <LogIn className="h-5 w-5" aria-hidden="true" />
              {t["auth.sign_in"]}
            </a>
          )}
        </div>
      </>
    );
  }

  const { data } = session;
  if (route.view === "admin" && data.me.admin) {
    return <AdminPage t={t} onBack={() => go({ view: "home" })} onChanged={reload} />;
  }
  if (route.view === "group" || route.view === "table" || route.view === "week") {
    const group = data.groups.find((g) => g.id === route.groupId);
    if (group && route.view === "table") {
      return (
        <GroupTable
          key={group.id}
          t={audienceStrings(t, group.audience)}
          data={data}
          group={group}
          today={today}
          apply={apply}
          onClose={() => go({ view: "group", groupId: group.id })}
        />
      );
    }
    if (group && route.view === "week") {
      return (
        <GroupWeek
          key={group.id}
          t={audienceStrings(t, group.audience)}
          data={data}
          group={group}
          today={today}
          onClose={() => go({ view: "group", groupId: group.id })}
        />
      );
    }
    if (group) {
      return (
        <GroupBoard
          key={group.id}
          t={audienceStrings(t, group.audience)}
          data={data}
          apply={apply}
          group={group}
          today={today}
          onBack={() => go({ view: "home" })}
          onTable={() => go({ view: "table", groupId: group.id })}
          onWeek={() => go({ view: "week", groupId: group.id })}
        />
      );
    }
  }

  return (
    <>
      {dev}
      <Home t={t} data={data} apply={apply} today={today} />
    </>
  );
}

/** Shows every reported or uncaught error in Arabic, above all screens including the table */
function ErrorBanner({ t }: { t: Strings }) {
  const [kind, setKind] = useState<ErrorKind | null>(null);

  useEffect(() => {
    const onReported = (e: Event) => setKind((e as CustomEvent<ErrorKind>).detail);
    // Errors thrown in event handlers or promises that nothing caught
    const onError = (e: ErrorEvent) => {
      console.error("[wird] unexpected:", e.error ?? e.message);
      setKind("unexpected");
    };
    const onRejection = (e: PromiseRejectionEvent) => reportError("unexpected", e.reason);
    window.addEventListener(ERROR_EVENT, onReported);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener(ERROR_EVENT, onReported);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  if (!kind) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 top-3 z-[70] mx-auto flex max-w-xl items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 shadow"
    >
      <p className="flex-1">{t[`error.${kind}`]}</p>
      <button
        type="button"
        onClick={() => setKind(null)}
        aria-label={t["error.dismiss"]}
        className="rounded-lg p-1 hover:bg-red-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** «جزاكم الله خيرًا» for a moment after settings or members are saved */
function SavedNotice({ t }: { t: Strings }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const onSaved = () => setShown(Date.now());
    window.addEventListener(NOTICE_EVENT, onSaved);
    return () => window.removeEventListener(NOTICE_EVENT, onSaved);
  }, []);

  useEffect(() => {
    if (!shown) return;
    const id = window.setTimeout(() => setShown(0), 2500);
    return () => window.clearTimeout(id);
  }, [shown]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-4 z-[70] flex justify-center"
    >
      {shown > 0 && (
        <p className="rounded-full bg-hasanat px-4 py-2 text-sm font-medium text-white shadow-lg">
          {t["notice.saved"]}
        </p>
      )}
    </div>
  );
}

export default function WirdApp({ t }: { t: Strings }) {
  return (
    <>
      <ErrorBanner t={t} />
      <SavedNotice t={t} />
      <Screens t={t} />
    </>
  );
}
