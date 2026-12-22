"use client";

// People: the team and the departments in one place. Views are `?view=list|departments`, the invite panel is `?invite=1`
// and the list can start on one department with `?dept=<id>|none`. The old /app/team and /app/departments redirect here.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import { Icon } from "@/components/Icon";
import { LockedFeature } from "@/components/app/LockedFeature";
import { Empty, PageHead, SkeletonBlocks } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { TourButton } from "@/components/guide/TourButton";
import { DepartmentsBoard } from "@/components/people/DepartmentsBoard";
import { InviteDrawer } from "@/components/people/InviteDrawer";
import { PeopleList } from "@/components/people/PeopleList";
import { FormerMembers, TeamQrButton } from "@/components/people/TeamExtras";
import { useDepartments } from "@/lib/hooks";
import { useI18n } from "@/lib/i18n/client";
import { departmentFromParam, parseView } from "@/lib/people/people";
import ps from "@/components/people/people.module.css";

export default function PeoplePage() {
  return (
    <Suspense fallback={<div className="view"><SkeletonBlocks rows={3} /></div>}>
      <PeopleContent />
    </Suspense>
  );
}

function PeopleContent() {
  const { current, isManager, isCompany, has, permitted } = useWs();
  // An employee with the "manage team" access sees the list and invites people; the rest stays with owners and admins.
  const canTeam = permitted("manage_team");
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view = parseView(params.get("view"));
  const inviting = params.get("invite") === "1";
  const departments = useDepartments(current.id, isManager && isCompany && has("departments"));
  const deptParam = params.get("dept");
  const initialDept = departmentFromParam(deptParam, deptParam === "none" ? [] : departments.data ?? []);
  const locked = isCompany && !has("departments");

  // Change one address part and keep the others, without jumping to the top.
  const go = useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  }, [params, pathname, router]);
  const openInvite = useCallback(() => go({ invite: "1" }), [go]);
  const closeInvite = useCallback(() => go({ invite: null }), [go]);

  if (!canTeam) {
    return (
      <div className="view">
        <PageHead title={t("team.peopleTitle")} sub={t("team.peopleSub")} />
        <div className="panel">
          <Empty title={t("team.notManagerTitle")} action={<Link className="btn sm" href="/app/cards">{t("team.goMyCard")}</Link>}>
            {t("team.notManagerText")}
          </Empty>
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <PageHead title={t("team.peopleTitle")} sub={t("team.peopleSub")}>
        <div className={ps.headTools}>
          <TourButton />
          {isCompany && isManager && (
            <div className="seg" role="group" aria-label={t("team.viewAria")}>
              <button type="button" aria-pressed={view === "list"} onClick={() => go({ view: null })}>{t("team.viewList")}</button>
              <button type="button" aria-pressed={view === "departments"} onClick={() => go({ view: "departments", dept: null })}>{t("team.viewDepartments")}</button>
            </div>
          )}
          {view === "departments" && isCompany && !locked && isManager && (
            <button type="button" className="btn ghost" data-guide="departments-main" onClick={() => go({ new: "1" })}><Icon name="plus" size="s" />{t("company.newDept")}</button>
          )}
          {isCompany && isManager && <TeamQrButton />}
          <button type="button" className="btn" data-guide="team-invite" onClick={openInvite}><Icon name="adduser" size="s" />{t("team.guideInvite")}</button>
        </div>
      </PageHead>

      {view === "departments" && isCompany && isManager ? (
        locked ? <LockedFeature feature="departments" variant="screen" /> : <DepartmentsBoard creating={params.get("new") === "1"} onCreatingDone={() => go({ new: null })} />
      ) : (
        <PeopleList key={initialDept} initialDept={initialDept} onInvite={openInvite} />
      )}

      {view === "list" && <FormerMembers />}

      {inviting && <InviteDrawer onClose={closeInvite} />}
    </div>
  );
}
