import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type PluginOption } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig(({ command }) => {
  const preset = process.env.NITRO_PRESET;
  const isVercel = preset === "vercel" || process.env.VERCEL === "1";
  const plugins: PluginOption[] = [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      importProtection: {
        behavior: "error",
        client: {
          files: ["**/server/**"],
          specifiers: ["server-only"],
        },
      },
      server: { entry: "server" },
    }),
  ];

  if (command === "build") {
    plugins.push(
      nitro({
        ...(preset ? { preset } : {}),
        output: isVercel
          ? { dir: ".vercel/output" }
          : {
              dir: "dist",
              serverDir: "dist/server",
              publicDir: "dist/client",
            },
        ...(preset === "cloudflare-module"
          ? { cloudflare: { nodeCompat: true, deployConfig: true } }
          : {}),
      }),
    );
  }

  plugins.push(viteReact());

  return {
    plugins,
    resolve: {
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    server: {
      host: "0.0.0.0",
      port: Number(process.env.PORT) || 5173,
    },
  };
});
