// @vitest-environment node
import nextConfig from "../../../next.config.mjs";

it("sends the removed daily pages to Today without browsers keeping it", async () => {
  expect(await nextConfig.redirects!()).toEqual([
    { source: "/games", destination: "/", permanent: false },
    { source: "/games/daily", destination: "/", permanent: false },
  ]);
});
