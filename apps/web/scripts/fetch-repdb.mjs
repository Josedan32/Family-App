/**
 * Puts RepDB's drawings in `public/repdb/<version>/`, before every build.
 *
 *     npm run repdb
 *
 * The license (https://github.com/RepDB/exercise-dataset, LICENSE-DATA.md)
 * allows using them inside the app, not publishing them again, and this
 * repository is public: the folder is ignored by git. The version is pinned in
 * `repdb.json`. Anything else is an error, which stops the build and leaves the
 * previous release running.
 *
 * `premium-samples/`, for evaluation only, never gets here.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

// Windows cannot delete a file while its cache keeps it open.
sharp.cache(false);

const ATTEMPTS = 3;
/** 56 CSS pixels on a phone with three real ones for each. */
const THUMB_PX = 168;
const FOLDERS = ["flat", "muscles"];

const root = fileURLToPath(new URL("..", import.meta.url));
const { commit, sha256 } = JSON.parse(await readFile(new URL("repdb.json", import.meta.url), "utf8"));
const target = join(root, "public", "repdb", commit.slice(0, 12));

const exists = (path) => access(path).then(() => true, () => false);

async function download() {
  const url = `https://codeload.github.com/RepDB/exercise-dataset/tar.gz/${commit}`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

/** Every picture by its path and content, so a changed, missing or extra one is noticed. */
async function fingerprint(images) {
  const lines = [];
  for (const folder of FOLDERS) {
    for (const name of await readdir(join(images, folder))) {
      const digest = createHash("sha256").update(await readFile(join(images, folder, name))).digest("hex");
      lines.push(`${folder}/${name} ${digest}\n`);
    }
  }
  return createHash("sha256").update(lines.sort().join("")).digest("hex");
}

async function build(work) {
  const archive = "repdb.tar.gz";
  await writeFile(join(work, archive), await download());
  // Relative paths: GNU tar takes the C: of a Windows path for a host.
  const top = `exercise-dataset-${commit}`;
  execFileSync("tar", ["-xzf", archive, ...FOLDERS.map((name) => `${top}/images/${name}`)], { cwd: work });
  const images = join(work, top, "images");
  const found = await fingerprint(images);
  if (found !== sha256) throw new Error(`RepDB's pictures are not the pinned version: ${found}`);

  const ready = join(work, "ready");
  for (const folder of ["full", "thumb", "muscle"]) await mkdir(join(ready, folder), { recursive: true });
  for (const name of await readdir(join(images, "muscles"))) {
    await copyFile(join(images, "muscles", name), join(ready, "muscle", name));
  }
  const drawings = await readdir(join(images, "flat"));
  await Promise.all(
    drawings.map(async (name) => {
      const source = join(images, "flat", name);
      await copyFile(source, join(ready, "full", name));
      // The list shows one pose: the finish, or the only one.
      if (name.endsWith("-start.webp")) return;
      const thumb = name.replace(/-(peak|main)\.webp$/, ".webp");
      await sharp(source).resize(THUMB_PX).webp({ quality: 78 }).toFile(join(ready, "thumb", thumb));
    }),
  );
  // Whole or not at all, and no older version left behind.
  await rm(join(root, "public", "repdb"), { recursive: true, force: true });
  await mkdir(join(root, "public", "repdb"), { recursive: true });
  await rename(ready, target);
  return drawings.length;
}

if (await exists(target)) {
  console.log(`RepDB ${commit.slice(0, 12)} already here`);
} else {
  // Inside the project: a rename cannot cross disks.
  const work = await mkdtemp(join(root, ".repdb-"));
  try {
    console.log(`RepDB ${commit.slice(0, 12)}: ${await build(work)} drawings`);
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}
