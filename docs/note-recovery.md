# Compare and recover notes

In Vault, choose **Revision history** from a note’s menu. Use **Older** and **Newer** to compare
each version with its predecessor. This also works for earlier versions of a live note changed
through import, sync or an agent.

Before deleting a manual note, review the affected links and attached files. Deletion removes the
note and links immediately. Attached files stay in their owner’s Gallery. Anyone relying on the
deleted note for access loses that route. Files leave any still-open session so its summary
cannot automatically share them again. References to other files disappear from the note.
No notice containing the title is sent to colleagues.

The confirmation offers to keep a private copy of the note’s text history for 30 days. Clear that
option to skip recovery. During the window, open **Recently deleted** in the same workspace,
choose a revision and select **Restore private copy**. Only the member who deleted the note can
use the archive. Agents cannot delete or restore notes.

A restore creates a new private note under `Recovered/` with the selected title, text and
frontmatter. It has its own ID and an explicit private setting even in a shared folder. A held
revision still requires review. Restoring leaves the original note, links, file attachments,
sharing rules and sync source untouched. The archive remains available until it expires.

## Retention and cleanup

Only the reviewed Vault delete operation creates an archive. Deletion by sync or removal of
a workspace, member or hive does not create one. Removing the associated user, member,
workspace or hive also removes their existing archives.

Expired revisions are inaccessible immediately. On databases with `pg_cron` enabled at migration
time, the hourly `purge-note-recovery` job removes up to 5,000 expired revisions per run. If the
extension is enabled later, schedule the same cleanup as database administrator.

```sql
select cron.schedule('purge-note-recovery', '17 * * * *', 'select public.purge_note_recovery()');
```

Without that extension, schedule `select public.purge_note_recovery()` in a trusted maintenance
job. Run it again when it returns 5,000 to drain a backlog.
