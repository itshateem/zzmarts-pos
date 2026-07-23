/**
 * Stand-in for `@aws-sdk/client-s3`.
 *
 * `unzipper` requires the AWS SDK inside `Open.s3_v3()`, to read a zip
 * straight out of an S3 bucket. This application only ever opens local
 * files, so that code path is never taken — but Rollup's CommonJS plugin
 * hoists the require to the top of the bundle, and the packaged app then
 * dies on launch with "Cannot find module '@aws-sdk/client-s3'".
 *
 * Aliasing it here bundles a few empty classes instead of ~20 MB of SDK.
 * Should anyone ever call the S3 helpers, they get a clear error rather
 * than a confusing missing-module trace.
 */
function unavailable(): never {
  throw new Error(
    'S3 support is not included in ZZ Marts POS. Backups are read from local files.',
  );
}

export class GetObjectCommand {
  constructor() {
    unavailable();
  }
}

export class HeadObjectCommand {
  constructor() {
    unavailable();
  }
}

export default { GetObjectCommand, HeadObjectCommand };
