import tailwind from "bun-plugin-tailwind";

await Bun.build({
	entrypoints: ["./src/server.ts"],
	outdir: "./dist",
	publicPath: "/",
	target: "bun",
	minify: true,
	plugins: [tailwind],
});
