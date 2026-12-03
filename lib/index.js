// dsh-software-developer: the bundle's root loader entry.
//
// The root row must be the bare package name (`dsh-software-developer`)
// because the Web client-modules scanner only recognizes bare package rows; a
// `pkg/subpath` loader row is invisible to it and its `dsh.client` bundle
// would never enter the browser graph. This entry therefore exposes the
// project workspace environment plugin, while the preset's skill provider
// loads the separate `./skills` entry (lib/skills.js).
//
// Keep this file free of logic: it is only the package root face so the
// scanner can find `exports["./client"]` and the Host can mount the
// environment plugin.

export {
  Config,
  FIELDS,
  SETTINGS_NAMESPACE,
  apply,
  default,
  inject,
  isDeveloperExecution,
  name,
  presentEnvironment,
  readEnvironment,
} from './environment.js'
