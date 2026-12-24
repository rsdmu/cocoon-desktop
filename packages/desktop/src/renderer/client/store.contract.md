`client/store.ts` (React external store, one per page) exports:

- `startStore(client: CocoonClient): Promise<void>`; `client(): CocoonClient`
- `useStore<T>(pick: (s: StoreState) => T): T` (stable by `Object.is`; use `useShallow(pick)` for objects)
- `StoreState = { link: "on"|"off"; app: AppState | null; details: Record<sessionId, SessionDetail>; docs: Record<docId, CanvasDoc>; changeSets: Record<docId, ChangeSet[]>; model progress: `modelProgress: ModelSetupProgressEvent|null`; }`
- `actions` (all optimistic where safe; every failure ends as a `toast` in the person's language and a rejected promise):
  `openSession(id)`, `newSession()`, `send(sessionId, input)`, `edit(docId, ops: DocOp[])` (queues, coalesces, rebases once on `stale`), `undo/redo(docId)`, `settle(docId, setId, choice)`, `patchSettings(values)`, `refresh()`.
- hooks: `useSettings()`, `useLocale(): "en"|"fr"`, `useSession(id)`, `useDoc(id)`, `useChanges(docId)`, `useMe()`, `useConnectors()`, `usePlugins()`, `useDevices()`, `useModel()`.
- `selection` store: `setSelection(sel: Selection | null)`, `useSelection()` (written by the canvas, read by the composer).
- `applyOpsLocally(content: DocContent, ops: DocOp[]): DocContent` comes from `@cocoon/shared` (`docOps.ts`): server and client use the same function.
