# FF Sensitive

3D Free Fire sensitivity, settings guide and HUD code app — **by M.A.M Farhan** (The ZH Creative).

- Phone scan (hacker-style, with sound effects) → device class → sensitivity for your style & fingers
- Sensitivity, game settings, HUD codes and tips come from the online config, so a Free Fire update only needs a change in the admin page:
  https://ff-sensitive.zhsurprise.workers.dev/admin
- APK is built by GitHub Actions on every push to `main` (see Releases).
- Ads use Google's AdMob **test** ids. Put your own AdMob app id and banner id in `app/build.gradle.kts` before publishing.

Not affiliated with Garena or Free Fire.

## Signing
The signing key is not in this repo. GitHub Actions reads it from the `FFS_KEY` secret (Settings > Secrets and variables > Actions).


## ZH Files (rule of the owner, 2026-12-24)
The owner keeps all project links and APKs in his ZH Files app. New versions are found by themselves from the latest GitHub release: keep the file names `FF-Sensitive-<tag>.apk` and `FF-Sensitive-Admin-<tag>.apk`. After a link change update his list too.
