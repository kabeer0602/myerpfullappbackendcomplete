const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { AndroidConfig, withAndroidManifest, withAppBuildGradle, withDangerousMod } = require("expo/config-plugins");

const shortObjectPaths = "-DCMAKE_OBJECT_PATH_MAX=248";

module.exports = ({ config }) => {
  const localAndroid = process.env.EXPO_PUBLIC_LOCAL_ANDROID === "1";
  const localPolicy = "@xml/my_erp_local_network";
  if (process.platform === "win32") {
    config = withAppBuildGradle(config, mod => {
      const source = mod.modResults.contents;
      if (mod.modResults.language === "groovy" && !source.includes(shortObjectPaths)) {
        mod.modResults.contents = source.replace(/(^[ \t]*defaultConfig[ \t]*\{)/m, `$1
        externalNativeBuild {
            cmake {
                arguments "${shortObjectPaths}"
            }
        }`);
      }
      return mod;
    });
  }
  config = withAndroidManifest(config, mod => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    if (localAndroid) {
      application.$["android:networkSecurityConfig"] = localPolicy;
    } else if (application.$["android:networkSecurityConfig"] === localPolicy) {
      delete application.$["android:networkSecurityConfig"];
    }
    return mod;
  });
  if (!localAndroid) return config;

  return withDangerousMod(config, ["android", mod => {
    const resources = join(mod.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
    mkdirSync(resources, { recursive: true });
    writeFileSync(join(resources, "my_erp_local_network.xml"), `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain>10.0.2.2</domain>
        <domain>127.0.0.1</domain>
    </domain-config>
</network-security-config>
`);
    return mod;
  }]);
};
