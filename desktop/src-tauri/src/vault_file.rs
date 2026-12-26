//! Tells the page that another program changed the vault file while a session is open (EU-04).
//!
//! AKM works on the vault that it read when it opened. A sync client or KeePassXC can replace the
//! file, and AKM would then show and copy an old secret. A save refuses to overwrite such a change
//! already (`changedOnDisk`); this check tells the person before that.
//!
//! No lock of the session is held while the file is read, because the drive can be slow.

use std::{
    fs,
    sync::{Arc, Mutex, PoisonError},
    time::{Duration, SystemTime},
};

use akm_core::vault::SavedFile;

use crate::{
    error::CommandError,
    session::{Access, Session, Snapshot},
};

/// A file system can keep times in steps of two seconds, so a file that was written a moment ago
/// can be replaced again and keep its time. The answer for such a file is not remembered.
const SETTLED: Duration = Duration::from_secs(5);

/// The last answer, with the size and the time that the file had. While they stay the same, the
/// file is not read again.
#[derive(Clone, Default)]
pub struct FileWatch(Arc<Mutex<Option<Seen>>>);

struct Seen {
    file: SavedFile,
    stamp: (u64, SystemTime),
    changed: bool,
}

impl FileWatch {
    /// A file that is missing or cannot be read gives an error: that is no answer, so the page
    /// keeps what it shows. A save or a reload by AKM itself while the file was read makes the
    /// answer stale, which is an error too.
    pub fn changed(&self, session: &Session, expected: Snapshot) -> Result<bool, CommandError> {
        let file = session
            .access_reviewed(Access::Read, expected, |vault| Ok(vault.saved_file()))?
            .value;
        // The size and the time come before the bytes. If the file is replaced in between, they
        // belong to the old file, and the next question reads the new one.
        let found = fs::metadata(file.path())
            .and_then(|found| Ok((found.len(), found.modified()?)))
            .map_err(unreadable)?;
        if let Some(seen) = &*self.0.lock().unwrap_or_else(PoisonError::into_inner) {
            if seen.file == file && seen.stamp == found {
                return Ok(seen.changed);
            }
        }
        let changed = file.changed().map_err(unreadable)?;
        session.access_reviewed(Access::Read, expected, |_| Ok(()))?;
        if found.1.elapsed().is_ok_and(|age| age > SETTLED) {
            *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(Seen {
                file,
                stamp: found,
                changed,
            });
        }
        Ok(changed)
    }
}

fn unreadable(error: std::io::Error) -> CommandError {
    CommandError::new("io", error.to_string())
}
