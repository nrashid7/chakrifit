function enabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export const googleOAuthEnabled = enabled(import.meta.env.VITE_GOOGLE_OAUTH_ENABLED);
export const managedApplicationsEnabled = enabled(
  import.meta.env.VITE_MANAGED_APPLICATIONS_ENABLED,
);
