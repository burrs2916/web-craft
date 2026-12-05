import i18n from "../../../core/i18n";
import { cleanupDisallowedKeys } from "../../../utils/cacheWhitelist";
import {
  MAX_REFRESH_RETRY,
  getRetryDelay,
  memoryCache,
  parseExpireTime,
  type AuthGet,
  type AuthSet,
} from "../shared";
import type { AuthState } from "../types";

let refreshTimer: number | null = null;
let countdownTimer: number | null = null;
let retryTimer: number | null = null;
let statusClearTimer: number | null = null;
let refreshRetryCount = 0;

type RefreshActionKeys =
  | "findExpirationTimeMapping"
  | "performRefresh"
  | "startRefreshTimer"
  | "stopRefreshTimer";

/**
 * 令牌刷新：查找过期时间映射、执行刷新请求（含失败重试与强制登出）、
 * 以及刷新计时器（到期前 threshold 秒触发）与倒计时秒数的启停。
 */
export function createRefreshActions(
  set: AuthSet,
  get: AuthGet,
): Pick<AuthState, RefreshActionKeys> {
  return {
    findExpirationTimeMapping: () => {
      const expMapping = get().webhook.endpoints
        .find((e) => e.responseMapping.some((m) => m.isExpirationTime))
        ?.responseMapping.find((m) => m.isExpirationTime);

      if (!expMapping) return null;

      const expiresInStr = get().getCachedValue(expMapping.targetKey);
      return { targetKey: expMapping.targetKey, expiresInStr };
    },

    performRefresh: async () => {
      const refreshEndpoint = get().webhook.endpoints.find(
        (e) => e.endpointType === "refresh"
      );

      if (!refreshEndpoint) {
        console.warn(i18n.t("store:refresh.s_1"));
        return;
      }

      set({ isRefreshing: true, refreshStatus: "idle" });

      try {
        const url = get().getEndpointUrl(refreshEndpoint);
        if (!url) {
          throw new Error(i18n.t("store:refresh.s_2"));
        }

        const headers = get().buildHeaders();
        const refreshToken = get().getRefreshToken();

        let requestUrl = url;
        let requestBody: string | FormData | undefined;

        if (refreshEndpoint.method === "GET") {
          if (refreshToken) {
            const sep = requestUrl.includes("?") ? "&" : "?";
            requestUrl = `${requestUrl}${sep}refreshToken=${encodeURIComponent(refreshToken)}`;
          }
        } else {
          const body: Record<string, string> = {};
          const formData: Record<string, string> = {};
          const queryParams: Record<string, string> = {};

          get().authParams.forEach((param) => {
            if (!param.value) return;
            switch (param.location) {
              case "body":
                body[param.key] = param.value;
                break;
              case "query":
                queryParams[param.key] = param.value;
                break;
              case "formData":
                formData[param.key] = param.value;
                break;
            }
          });

          if (refreshToken) {
            queryParams["refreshToken"] = refreshToken;
          }

          if (Object.keys(queryParams).length > 0) {
            const searchParams = new URLSearchParams(queryParams);
            requestUrl = `${url}${url.includes("?") ? "&" : "?"}${searchParams.toString()}`;
          }

          if (Object.keys(formData).length > 0) {
            const fd = new FormData();
            Object.entries(formData).forEach(([k, v]) => fd.append(k, v));
            Object.entries(body).forEach(([k, v]) => fd.append(k, v));
            requestBody = fd;
            delete headers["Content-Type"];
          } else if (Object.keys(body).length > 0) {
            requestBody = JSON.stringify(body);
          }
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), get().webhook.request.timeout);

        const response = await fetch(requestUrl, {
          method: refreshEndpoint.method,
          headers,
          body: refreshEndpoint.method !== "GET" ? requestBody : undefined,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(i18n.t(`store:refresh.t_3`, { p0: response.status, p1: errorText }));
        }

        const responseData = await response.json();
        console.log(i18n.t("store:refresh.s_4"));
        console.log(i18n.t("store:refresh.s_5"), refreshEndpoint);
        console.log(i18n.t("store:refresh.s_6"), refreshEndpoint.responseMapping);
        console.log(i18n.t("store:refresh.s_7"), responseData);

        // 检查业务状态码
        if (responseData.code !== 0 && responseData.code !== undefined) {
          const errorMsg = responseData.msg || i18n.t("store:refresh.s_8");
          console.error(i18n.t("store:refresh.s_9"), errorMsg, "code:", responseData.code);

          // 如果是无效刷新令牌，直接登出
          if (responseData.code === 400 && responseData.msg?.includes(i18n.t("store:refresh.s_10"))) {
            console.warn(i18n.t("store:refresh.s_11"));
            get().stopRefreshTimer();
            get().clearAllTokens();
            get().clearAllCachedValues();
            get().clearCurrentUser();
            cleanupDisallowedKeys();
            set({ tokenExpiresIn: null, isRefreshing: false, refreshStatus: null });
            return;
          }

          throw new Error(errorMsg);
        }

        get().extractAndCacheResponse(refreshEndpoint, responseData);

        const tokenKey = get().webhook.token.key || "accessToken";
        const newToken = get().getCachedValue(tokenKey);
        console.log(i18n.t("store:refresh.s_12"), newToken ? i18n.t("store:refresh.s_13") : i18n.t("store:refresh.s_14"), "key:", tokenKey);
        if (newToken) {
          get().setToken(newToken);
        }

        const refreshTokenKey = "refreshToken";
        const newRefreshToken = get().getCachedValue(refreshTokenKey);
        console.log(i18n.t("store:refresh.s_15"), newRefreshToken ? i18n.t("store:refresh.s_16") : i18n.t("store:refresh.s_17"));
        if (newRefreshToken) {
          get().setRefreshToken(newRefreshToken);
        }

        refreshRetryCount = 0;
        set({ refreshStatus: "success" });

        console.log(i18n.t("store:refresh.s_18"), memoryCache);

        // 查找所有端点中标记了 isExpirationTime 的映射
        const allEndpoints = get().webhook.endpoints;
        const allExpMappings = allEndpoints.flatMap(e =>
          e.responseMapping.filter(m => m.isExpirationTime).map(m => ({ endpoint: e.name, mapping: m }))
        );
        console.log(i18n.t("store:refresh.s_19"), allExpMappings);

        const expInfo = get().findExpirationTimeMapping();
        console.log(i18n.t("store:refresh.s_20"), expInfo);
        if (expInfo && expInfo.expiresInStr) {
          const newExpiresIn = parseExpireTime(expInfo.expiresInStr);
          console.log(i18n.t("store:refresh.s_21"), newExpiresIn, i18n.t("store:refresh.s_22"), expInfo.expiresInStr);
          if (newExpiresIn > 0) {
            get().startRefreshTimer(newExpiresIn);
          } else {
            console.warn(i18n.t("store:refresh.s_23"), newExpiresIn, i18n.t("store:refresh.s_24"));
            const refreshExpMapping = refreshEndpoint.responseMapping.find((m) => m.isExpirationTime);
            if (refreshExpMapping) {
              const rawValue = get().getCachedValue(refreshExpMapping.targetKey);
              console.log(i18n.t("store:refresh.s_25"), rawValue);
            }
          }
        } else {
          console.warn(i18n.t("store:refresh.s_26"));
          const refreshExpMapping = refreshEndpoint.responseMapping.find((m) => m.isExpirationTime);
          if (refreshExpMapping) {
            const rawValue = get().getCachedValue(refreshExpMapping.targetKey);
            console.log(i18n.t("store:refresh.s_27"), rawValue);
            if (rawValue) {
              const newExpiresIn = parseExpireTime(rawValue);
              if (newExpiresIn > 0) {
                get().startRefreshTimer(newExpiresIn);
              }
            }
          }
        }

        if (statusClearTimer !== null) {
          clearTimeout(statusClearTimer);
          statusClearTimer = null;
        }
        statusClearTimer = window.setTimeout(() => {
          statusClearTimer = null;
          if (get().refreshStatus === "success") {
            set({ refreshStatus: null });
          }
        }, 3000);

      } catch (error) {
        console.error(i18n.t("store:refresh.s_28"), error);
        set({ refreshStatus: "error" });

        const currentExpiresIn = get().tokenExpiresIn;
        if (currentExpiresIn !== null && currentExpiresIn <= 0) {
          console.warn(i18n.t("store:refresh.s_29"));
          get().stopRefreshTimer();
          get().clearAllTokens();
          get().clearAllCachedValues();
          get().clearCurrentUser();
          cleanupDisallowedKeys();
          set({ tokenExpiresIn: null, isRefreshing: false, refreshStatus: null });
          return;
        }

        if (refreshRetryCount < MAX_REFRESH_RETRY) {
          const retryDelay = getRetryDelay(refreshRetryCount);
          refreshRetryCount++;
          console.log(i18n.t(`store:refresh.t_30`, { p0: refreshRetryCount, p1: MAX_REFRESH_RETRY, p2: retryDelay / 1000 }));
          if (retryTimer !== null) {
            clearTimeout(retryTimer);
          }
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            if (get().isAuthenticated() && get().tokenExpiresIn !== null) {
              get().performRefresh();
            }
          }, retryDelay);
        } else {
          console.warn(i18n.t("store:refresh.s_31"));
        }

        if (statusClearTimer !== null) {
          clearTimeout(statusClearTimer);
          statusClearTimer = null;
        }
        statusClearTimer = window.setTimeout(() => {
          statusClearTimer = null;
          if (get().refreshStatus === "error") {
            set({ refreshStatus: null });
          }
        }, 5000);

      } finally {
        set({ isRefreshing: false });
      }
    },

    startRefreshTimer: (expiresIn: number) => {
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      refreshRetryCount = 0;

      const { refresh } = get().webhook;
      const threshold = refresh.threshold ?? 30;

      if (expiresIn <= 0) {
        console.warn(i18n.t("store:refresh.s_32"), expiresIn);
        return;
      }

      set({ tokenExpiresIn: expiresIn, refreshStatus: "idle" });

      countdownTimer = window.setInterval(() => {
        const currentExpiresIn = get().tokenExpiresIn;
        if (currentExpiresIn !== null && currentExpiresIn > 0) {
          set({ tokenExpiresIn: currentExpiresIn - 1 });
        } else {
          if (countdownTimer !== null) {
            clearInterval(countdownTimer);
            countdownTimer = null;
          }
          set({ tokenExpiresIn: 0 });
        }
      }, 1000);

      let delayMs = (expiresIn - threshold) * 1000;

      if (delayMs <= 0) {
        delayMs = 1000;
      }

      refreshTimer = window.setTimeout(async () => {
        await get().performRefresh();
      }, delayMs);
    },

    stopRefreshTimer: () => {
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (statusClearTimer !== null) {
        clearTimeout(statusClearTimer);
        statusClearTimer = null;
      }
      refreshRetryCount = 0;
      set({ tokenExpiresIn: null, isRefreshing: false, refreshStatus: null });
    },
  };
}