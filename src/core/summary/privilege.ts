import type { SystemSnapshot } from "../services/system/types";
import type { Source } from "./chips";

/** admin = elevado; user = sem privilégios de administrador; checking = lendo; unknown = não foi possível saber. */
export type PrivilegeState = "admin" | "user" | "checking" | "unknown";

export function privilegeState(snapshot: Source<SystemSnapshot>): PrivilegeState {
  if (snapshot.status === "loading") return "checking";
  if (snapshot.status === "unavailable" || snapshot.data.privileges.status !== "available") return "unknown";
  return snapshot.data.privileges.value.isElevated ? "admin" : "user";
}
