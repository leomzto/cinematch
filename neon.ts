import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: false,
  branch: (branch: { isDefault?: boolean; exists?: boolean }) => {
    if (branch.isDefault) {
      return {};
    }
    if (!branch.exists) {
      return { ttl: "7d" };
    }
    return {};
  },
});