// Gives Electron's program file Warqly's own name, which Windows shows in Task Manager, and turns off the
// switches that let another program run its own code as Warqly.
//   node brand_exe.mjs <Warqly.exe> <version>        (needs build-kit/package.json)
import { NtExecutable, NtExecutableResource, Resource } from "resedit";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
import fs from "node:fs";

const [, , file, version] = process.argv;
const exe = NtExecutable.from(fs.readFileSync(file), { ignoreCert: true });
const res = NtExecutableResource.from(exe);
const info = Resource.VersionInfo.fromEntries(res.entries)[0];
const [major, minor, patch] = version.split(/[.-]/).map(Number);
info.setFileVersion(major, minor, patch, 0, 1033);
info.setProductVersion(major, minor, patch, 0, 1033);
info.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: "ورقلي", ProductName: "ورقلي", CompanyName: "Warqly", InternalName: "Warqly", OriginalFilename: "Warqly.exe",
  FileVersion: version, ProductVersion: version, LegalCopyright: "AGPL-3.0. Built with Electron, (C) GitHub, Inc.",
});
info.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(file, Buffer.from(exe.generate()));

await flipFuses(file, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
});
