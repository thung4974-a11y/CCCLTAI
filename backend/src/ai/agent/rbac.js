"use strict";

/**
 * RBAC Matrix & User Context Resolver for TourOS AI (Node 18+).
 * Direct 1-1 port of ai-service/app/agent/security.py ROLE_ACCESS_LEVELS & ROLE_ALLOWED_TOOLS.
 */

const ROLE_ACCESS_LEVELS = {
  guest: ["public"],
  nv_sale: ["public", "internal"],
  nv_hdv: ["public", "internal"],
  lead_sale: ["public", "internal", "management"],
  lead_hdv: ["public", "internal", "management"],
  operations: ["public", "internal"], // Explicitly excludes financial management docs
  founder: ["public", "internal", "management"],
};

const ROLE_ALLOWED_TOOLS = {
  guest: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "get_weather_forecast",
    "plan_route",
    "lookup_by_code",
  ]),
  nv_sale: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "extract_booking_fields",
    "create_draft_booking",
    "get_my_commission_progress",
    "get_weather_forecast",
    "plan_route",
    "lookup_by_code",
  ]),
  nv_hdv: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "get_weather_forecast",
    "plan_route",
    "get_tour_manifest_masked",
    "lookup_by_code",
  ]),
  lead_sale: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "extract_booking_fields",
    "create_draft_booking",
    "get_my_commission_progress",
    "get_weather_forecast",
    "plan_route",
    "get_tour_manifest_masked",
    "get_finance_summary",
    "send_team_notification",
    "lookup_by_code",
  ]),
  lead_hdv: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "get_weather_forecast",
    "plan_route",
    "get_tour_manifest_masked",
    "suggest_hdv_assignment",
    "get_finance_summary",
    "send_team_notification",
    "lookup_by_code",
  ]),
  operations: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "extract_booking_fields",
    "create_draft_booking",
    "get_weather_forecast",
    "plan_route",
    "get_tour_manifest_masked",
    "suggest_hdv_assignment",
    "send_team_notification",
    "lookup_by_code",
    // Explicitly NO get_my_commission_progress, NO get_finance_summary, NO manage_tour_draft
  ]),
  founder: new Set([
    "search_knowledge_base",
    "get_available_tours",
    "check_car_slots",
    "calculate_tour_quote",
    "extract_booking_fields",
    "create_draft_booking",
    "get_my_commission_progress",
    "get_weather_forecast",
    "plan_route",
    "get_tour_manifest_masked",
    "suggest_hdv_assignment",
    "get_finance_summary",
    "send_team_notification",
    "lookup_by_code",
    "manage_tour_draft",
  ]),
};

function resolveUserContext({ userId = null, role = "guest", teamId = null, fullName = "" } = {}) {
  let normRole = String(role || "guest").trim().toLowerCase();
  if (normRole === "admin" || normRole === "superadmin") normRole = "founder";
  if (!ROLE_ACCESS_LEVELS[normRole]) normRole = "guest";

  let scope = "OWN";
  let uid = userId !== null && userId !== undefined && userId !== "" ? Number(userId) : null;
  if (Number.isNaN(uid)) uid = null;

  if (normRole === "guest") {
    scope = "PUBLIC";
    uid = null;
  } else if (normRole === "founder" || normRole === "operations") {
    scope = "GLOBAL";
    if (!uid) uid = normRole === "founder" ? 1 : 2;
  } else if (normRole === "lead_sale" || normRole === "lead_hdv") {
    scope = "TEAM";
    if (!uid) uid = normRole === "lead_sale" ? 3 : 5;
  } else {
    scope = "OWN";
    if (!uid) uid = normRole === "nv_sale" ? 6 : 9;
  }

  let tid = teamId !== null && teamId !== undefined && teamId !== "" ? Number(teamId) : null;
  if (Number.isNaN(tid)) tid = null;

  return {
    user_id: uid,
    role: normRole,
    scope,
    team_id: tid,
    full_name: fullName || normRole,
  };
}

function getAllowedAccessLevels(ctx) {
  return ROLE_ACCESS_LEVELS[ctx.role] || ["public"];
}

function getAllowedTools(ctx) {
  return ROLE_ALLOWED_TOOLS[ctx.role] || ROLE_ALLOWED_TOOLS.guest;
}

module.exports = {
  ROLE_ACCESS_LEVELS,
  ROLE_ALLOWED_TOOLS,
  resolveUserContext,
  getAllowedAccessLevels,
  getAllowedTools,
};
