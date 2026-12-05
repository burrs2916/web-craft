import i18n from "../../core/i18n";
import type { AuthPreset, SuggestedEndpoint, SuggestedHeader, SuggestedParam } from "./types";

export const SUGGESTED_HEADERS: Record<string, SuggestedHeader> = {
  authorization: {
    headerName: "Authorization",
    valueTemplate: "Bearer ${auth_token}",
    label: i18n.t("services:constants.label_1"),
    description: i18n.t("services:constants.description_2"),
    category: i18n.t("services:constants.category_3")
  },
  tenantId: {
    headerName: "tenant-id",
    valueTemplate: "${tenant_id}",
    label: i18n.t("services:constants.label_4"),
    description: i18n.t("services:constants.description_5"),
    category: i18n.t("services:constants.category_6")
  },
  visitTenantId: {
    headerName: "visit-tenant-id",
    valueTemplate: "${visit_tenant_id}",
    label: i18n.t("services:constants.label_7"),
    description: i18n.t("services:constants.description_8"),
    category: i18n.t("services:constants.category_9")
  },
  cacheControl: {
    headerName: "Cache-Control",
    valueTemplate: "no-cache",
    label: i18n.t("services:constants.label_10"),
    description: i18n.t("services:constants.description_11"),
    category: i18n.t("services:constants.category_12")
  },
  pragma: {
    headerName: "Pragma",
    valueTemplate: "no-cache",
    label: "Pragma",
    description: i18n.t("services:constants.description_13"),
    category: i18n.t("services:constants.category_14")
  },
  contentType: {
    headerName: "Content-Type",
    valueTemplate: "application/json",
    label: i18n.t("services:constants.label_15"),
    description: i18n.t("services:constants.description_16"),
    category: i18n.t("services:constants.category_17")
  },
  formData: {
    headerName: "Content-Type",
    valueTemplate: "application/x-www-form-urlencoded",
    label: i18n.t("services:constants.label_18"),
    description: i18n.t("services:constants.description_19"),
    category: i18n.t("services:constants.category_20")
  },
  apiKey: {
    headerName: "X-API-Key",
    valueTemplate: "${api_key}",
    label: "API Key",
    description: i18n.t("services:constants.description_21"),
    category: i18n.t("services:constants.category_22")
  }
};

export const AUTH_PRESETS: Record<AuthPreset, {
  label: string;
  description: string;
  suggestedParams: SuggestedParam[];
  suggestedEndpoints: SuggestedEndpoint[];
}> = {
  keycloak: {
    label: "Keycloak",
    description: i18n.t("services:constants.description_23"),
    suggestedParams: [
      { key: "tenant", label: i18n.t("services:constants.label_24"), location: "body", required: true, description: i18n.t("services:constants.description_25") },
      { key: "client_id", label: i18n.t("services:constants.label_26"), location: "body", required: true },
      { key: "client_secret", label: i18n.t("services:constants.label_27"), location: "body", required: true },
      { key: "username", label: i18n.t("services:constants.label_28"), location: "body", required: true },
      { key: "password", label: i18n.t("services:constants.label_29"), location: "body", required: true },
      { key: "grant_type", label: i18n.t("services:constants.label_30"), location: "body", required: true },
      { key: "scope", label: i18n.t("services:constants.label_31"), location: "body", required: false }
    ],
    suggestedEndpoints: [
      {
        name: i18n.t("services:constants.name_32"),
        path: "/realms/{tenant}/protocol/openid-connect/token",
        method: "POST",
        suggestedMappings: [
          { sourcePath: "access_token", targetKey: "accessToken" },
          { sourcePath: "refresh_token", targetKey: "refreshToken" },
          { sourcePath: "expires_in", targetKey: "expiresIn" },
        ],
        bindToMenu: true,
        menuIcon: "login",
      },
      {
        name: i18n.t("services:constants.name_33"),
        path: "/realms/{tenant}/protocol/openid-connect/logout",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "logout",
      },
      {
        name: i18n.t("services:constants.name_34"),
        path: "/realms/{tenant}/protocol/openid-connect/userinfo",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: false,
        menuIcon: "verify",
      },
      {
        name: i18n.t("services:constants.name_35"),
        path: "/realms/{tenant}/protocol/openid-connect/token",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "refresh",
      },
      {
        name: i18n.t("services:constants.name_36"),
        path: "/realms/{tenant}/protocol/openid-connect/userinfo",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "userInfo",
      },
      {
        name: i18n.t("services:constants.name_37"),
        path: "/admin/realms",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: false,
        menuIcon: "settings",
      },
    ],
  },
  auth0: {
    label: "Auth0",
    description: i18n.t("services:constants.description_38"),
    suggestedParams: [
      { key: "client_id", label: i18n.t("services:constants.label_39"), location: "body", required: true },
      { key: "client_secret", label: i18n.t("services:constants.label_40"), location: "body", required: true },
      { key: "domain", label: i18n.t("services:constants.label_41"), location: "body", required: true },
      { key: "username", label: i18n.t("services:constants.label_42"), location: "body", required: true },
      { key: "password", label: i18n.t("services:constants.label_43"), location: "body", required: true },
      { key: "grant_type", label: i18n.t("services:constants.label_44"), location: "body", required: true },
      { key: "scope", label: i18n.t("services:constants.label_45"), location: "body", required: false },
      { key: "audience", label: i18n.t("services:constants.label_46"), location: "body", required: false }
    ],
    suggestedEndpoints: [
      {
        name: i18n.t("services:constants.name_47"),
        path: "/oauth/token",
        method: "POST",
        suggestedMappings: [
          { sourcePath: "access_token", targetKey: "accessToken" },
          { sourcePath: "refresh_token", targetKey: "refreshToken" },
          { sourcePath: "expires_in", targetKey: "expiresIn" },
        ],
        bindToMenu: true,
        menuIcon: "login",
      },
      {
        name: i18n.t("services:constants.name_48"),
        path: "/v2/logout",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "logout",
      },
      {
        name: i18n.t("services:constants.name_49"),
        path: "/userinfo",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: false,
        menuIcon: "verify",
      },
      {
        name: i18n.t("services:constants.name_50"),
        path: "/oauth/token",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "refresh",
      },
      {
        name: i18n.t("services:constants.name_51"),
        path: "/userinfo",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "userInfo",
      },
    ],
  },
  internal: {
    label: i18n.t("services:constants.label_52"),
    description: i18n.t("services:constants.description_53"),
    suggestedParams: [
      { key: "username", label: i18n.t("services:constants.label_54"), location: "body", required: true },
      { key: "password", label: i18n.t("services:constants.label_55"), location: "body", required: true },
      { key: "tenantId", label: i18n.t("services:constants.label_56"), location: "body", required: false, description: i18n.t("services:constants.description_57") },
      { key: "email", label: i18n.t("services:constants.label_58"), location: "body", required: false },
      { key: "phone", label: i18n.t("services:constants.label_59"), location: "body", required: false },
    ],
    suggestedEndpoints: [
      {
        name: i18n.t("services:constants.name_60"),
        path: "/auth/login",
        method: "POST",
        suggestedMappings: [
          { sourcePath: "data.accessToken", targetKey: "accessToken" },
          { sourcePath: "data.refreshToken", targetKey: "refreshToken" },
          { sourcePath: "data.expiresIn", targetKey: "expiresIn" },
          { sourcePath: "data.userId", targetKey: "userId" },
        ],
        bindToMenu: true,
        menuIcon: "login",
      },
      {
        name: i18n.t("services:constants.name_61"),
        path: "/auth/logout",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "logout",
      },
      {
        name: i18n.t("services:constants.name_62"),
        path: "/auth/validate",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: false,
        menuIcon: "verify",
      },
      {
        name: i18n.t("services:constants.name_63"),
        path: "/auth/refresh",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "refresh",
      },
      {
        name: i18n.t("services:constants.name_64"),
        path: "/auth/userinfo",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "userInfo",
      },
    ],
  },
  custom: {
    label: i18n.t("services:constants.label_65"),
    description: i18n.t("services:constants.description_66"),
    suggestedParams: [
      { key: "username", label: i18n.t("services:constants.label_67"), location: "body", required: true },
      { key: "password", label: i18n.t("services:constants.label_68"), location: "body", required: true },
      { key: "email", label: i18n.t("services:constants.label_69"), location: "body", required: false },
      { key: "phone", label: i18n.t("services:constants.label_70"), location: "body", required: false },
      { key: "api_key", label: "API Key", location: "body", required: false },
      { key: "client_id", label: i18n.t("services:constants.label_71"), location: "body", required: false },
      { key: "client_secret", label: i18n.t("services:constants.label_72"), location: "body", required: false },
      { key: "grant_type", label: i18n.t("services:constants.label_73"), location: "body", required: false },
      { key: "scope", label: i18n.t("services:constants.label_74"), location: "body", required: false }
    ],
    suggestedEndpoints: [
      {
        name: i18n.t("services:constants.name_75"),
        path: "/auth/login",
        method: "POST",
        suggestedMappings: [
          { sourcePath: "token", targetKey: "auth_token" },
        ],
        bindToMenu: true,
        menuIcon: "login",
      },
      {
        name: i18n.t("services:constants.name_76"),
        path: "/auth/logout",
        method: "POST",
        suggestedMappings: [],
        bindToMenu: true,
        menuIcon: "logout",
      },
      {
        name: i18n.t("services:constants.name_77"),
        path: "/auth/validate",
        method: "GET",
        suggestedMappings: [],
        bindToMenu: false,
        menuIcon: "verify",
      },
      {
        name: i18n.t("services:constants.name_78"),
        path: "/auth/refresh",
        method: "POST",
        suggestedMappings: [
          { sourcePath: "token", targetKey: "auth_token" },
        ],
        bindToMenu: true,
        menuIcon: "refresh",
      },
    ],
  },
};