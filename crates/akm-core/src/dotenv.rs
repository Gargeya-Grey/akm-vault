use std::collections::HashSet;

use zeroize::Zeroizing;

use crate::error::{Error, Result};
use crate::model::is_valid_env_var;

/// The largest document `parse` reads. A larger one is refused before any line is read.
pub const MAX_BYTES: usize = 256 * 1024;
/// The longest physical line, without its line ending.
pub const MAX_LINE_BYTES: usize = 16 * 1024;
/// The most entries in one document.
pub const MAX_ENTRIES: usize = 500;

#[cfg(test)]
thread_local! {
    static WORK: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Counts the bytes that `parse` scans to number its lines and the name comparisons that it
/// makes, so that a test can prove a bound on its work by a count and not by a clock.
fn work(steps: usize) {
    #[cfg(test)]
    WORK.with(|work| work.set(work.get().saturating_add(steps)));
    let _ = steps;
}

/// How `line` writes a value. The rule was measured with seven readers that developers use
/// (docs/design/unit3.md, D1, "What AKM writes").
#[derive(Clone, Copy, PartialEq, Eq)]
enum Form {
    Bare,
    /// Literal, with real line breaks. Every reader takes this form as it stands.
    Single,
    /// Only for what single quotes cannot hold: a single quote, a CR, or a backslash at the end,
    /// where python-dotenv would read the closing quote as a part of the value.
    Double,
}

fn form(value: &str) -> Form {
    let bare = |ch: char| {
        ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '/' | ':' | '@' | '+')
    };
    if !value.is_empty() && value.chars().all(bare) {
        Form::Bare
    } else if value.contains(['\'', '\r']) || value.ends_with('\\') {
        Form::Double
    } else {
        Form::Single
    }
}

/// The names of the entries whose value common readers do not read alike (EU-02). Some of them
/// replace a `$NAME`, turn two backslashes into one, or do not undo the escapes that double
/// quotes need. No way to write such a value suits them all, so the person must hear of it.
pub fn read_differently(entries: &[(String, String)]) -> Vec<String> {
    let differs = |value: &str| {
        let form = form(value);
        form != Form::Bare
            && (value.contains(['$', '\r'])
                || value.contains("\\\\")
                || form == Form::Double && value.contains(['"', '\\', '`']))
    };
    entries
        .iter()
        .filter(|(_, value)| differs(value))
        .map(|(name, _)| name.clone())
        .collect()
}

/// Render one `NAME=value` line, quoting only when the value needs it.
///
/// Single-quoted values are literal. Double-quoted values escape a backslash, a double quote
/// and a CR, and keep every other character, so `parse` round-trips whatever `line` produces.
///
/// The line is written into one buffer of its exact length, so the value is never copied
/// into a buffer that is freed without clearing: no intermediate string, and no old buffer of
/// a string that grew (FV-10). The caller clears the line that it gets.
pub fn line(name: &str, value: &str) -> String {
    let form = form(value);
    let escape = |ch: char| match ch {
        '\\' => Some("\\\\"),
        '"' => Some("\\\""),
        '\r' => Some("\\r"),
        _ => None,
    };
    let (quote, value_length) = match form {
        Form::Bare => ("", value.len()),
        Form::Single => ("'", value.len()),
        Form::Double => (
            "\"",
            value
                .chars()
                .map(|ch| escape(ch).map_or(ch.len_utf8(), str::len))
                .sum(),
        ),
    };
    let mut out = String::with_capacity(name.len() + 1 + 2 * quote.len() + value_length);
    out.push_str(name);
    out.push('=');
    out.push_str(quote);
    if form == Form::Double {
        for ch in value.chars() {
            match escape(ch) {
                Some(text) => out.push_str(text),
                None => out.push(ch),
            }
        }
    } else {
        out.push_str(value);
    }
    out.push_str(quote);
    out
}

/// Render every entry as one document, one `line` for each entry, each with a line feed.
///
/// The document is one buffer of its exact length. A text that grows frees each shorter
/// buffer without clearing it, with the values in it (D2A-03). The list of the lines holds
/// their addresses only, and each line is cleared when it is dropped.
pub fn document(entries: &[(String, String)]) -> Zeroizing<String> {
    let lines: Vec<Zeroizing<String>> = entries
        .iter()
        .map(|(name, value)| Zeroizing::new(line(name, value)))
        .collect();
    let length = lines.iter().map(|line| line.len() + 1).sum();
    let mut out = Zeroizing::new(String::with_capacity(length));
    for line in &lines {
        out.push_str(line);
        out.push('\n');
    }
    out
}

/// Parse a dotenv document with the AKM profile (docs/design/unit3.md, section 2).
///
/// A leading byte order mark is dropped. A line ends at a line feed or a CR LF pair. Blank
/// lines and `#` comment lines are ignored, and so are `export ` prefixes. A value is
/// single-quoted (literal), double-quoted (escapes `\n \r \t \" \\`, may span lines) or
/// unquoted (a ` #` starts a comment). Nothing is executed or interpolated. A repeated name,
/// a malformed line or a document beyond the limits is an error, never a silent skip. An
/// error names the line and never repeats file content.
///
/// Each value is read into a buffer of its exact length, which never grows, and stays in a
/// buffer that is cleared when it is dropped until `parse` returns it: the entries read so
/// far, and the value being read, are cleared on every way out, also an error (FW-09). The
/// caller clears the text that it passes and the entries that it gets.
pub fn parse(input: &str) -> Result<Vec<(String, String)>> {
    read(input, is_valid_env_var).map(|read| read.entries)
}

/// What a `.env` file holds that an export does not write, so a save over the file removes it.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Lost {
    /// The variables with a value, in the order of the file.
    pub names: Vec<String>,
    /// The comments and the variables without a value.
    pub others: usize,
}

/// Compares the file that a save replaces with the names that the save writes (EU-03).
/// `None`: the text does not follow the AKM profile, or other readers do not end each value where
/// AKM does, so nothing here can say what it holds.
///
/// It takes the names that other programs use too (`port`, `app.name`), which an import refuses.
/// A name comes from a text that parses as a whole, because in a broken one the rest of a secret
/// over several lines can look like a name. The end of such a secret (`abcd==`) parses as a name
/// with no value, so a name without a value is counted and never given.
pub fn lost(old: &str, written: &[String]) -> Option<Lost> {
    let named = |name: &str| {
        name.len() <= 256
            && name.starts_with(|ch: char| ch.is_ascii_alphabetic() || ch == '_')
            && name
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.'))
    };
    let read = read(old, named).ok()?;
    let mut lost = Lost {
        names: Vec::new(),
        others: read.comments,
    };
    for (name, value) in &*Zeroizing::new(read.entries) {
        if written.contains(name) {
            continue;
        }
        if value.trim_matches('=').is_empty() {
            lost.others += 1;
        } else {
            lost.names.push(name.clone());
        }
    }
    (read.same_ends || lost.names.is_empty()).then_some(lost)
}

struct Read {
    entries: Vec<(String, String)>,
    comments: usize,
    /// Every value ends at the same place for the other readers too (`ends_differ`).
    same_ends: bool,
}

/// Whether another reader can take more lines into a value than AKM does. Then a line that AKM
/// reads as `NAME=value` can be a part of a secret. `raw` is the value as the file holds it, with
/// its quotes: some readers take backticks as quotes, some take a backslash before a quote as an
/// escape in every kind of quote, a shell also joins a line that ends in a backslash, and Node
/// takes the next line for a value of blanks only.
fn ends_differ(raw: &str, quote: Option<char>) -> bool {
    match quote {
        Some('\'') => raw.contains("\\'"),
        Some(_) => raw.contains("\\\"") || raw.contains('`'),
        None => {
            raw.contains(['\'', '"', '`'])
                || raw.ends_with('\\')
                || !raw.is_empty() && raw.trim_matches([' ', '\t']).is_empty()
        }
    }
}

/// `parse` for the names that `valid` takes, with what `lost` needs to know about the text.
fn read(input: &str, valid: impl Fn(&str) -> bool) -> Result<Read> {
    if input.len() > MAX_BYTES {
        return Err(Error::Invalid(format!(
            "the file is larger than {} KiB ({} bytes)",
            MAX_BYTES / 1024,
            input.len()
        )));
    }
    let input = input.strip_prefix('\u{feff}').unwrap_or(input);
    if let Some(at) = input.find('\0') {
        return Err(at_line(
            line_of(input, at),
            "contains a NUL character".into(),
        ));
    }

    let mut out: Zeroizing<Vec<(String, String)>> = Zeroizing::new(Vec::new());
    let mut names: HashSet<&str> = HashSet::new();
    let mut comments = 0;
    let mut same_ends = true;
    let mut position = 0;
    // The number of the line that starts at `position`. It is counted as the parse goes, so
    // the work stays linear in the size of the document (CORE-R2-06).
    let mut line_number = 1;

    while position < input.len() {
        let first = line_number;
        let (line_end, next) = match input[position..].find('\n') {
            Some(offset) => (position + offset, position + offset + 1),
            None => (input.len(), input.len()),
        };
        let line = without_cr(&input[position..line_end], line_end < input.len());
        check_length(line, first)?;
        let trimmed = line.trim_start_matches([' ', '\t']);
        if trimmed.is_empty() || trimmed.starts_with('#') {
            reject_lone_cr(line, first)?;
            comments += usize::from(!trimmed.is_empty());
            position = next;
            line_number += 1;
            continue;
        }

        let (head, after_equals) = trimmed
            .split_once('=')
            .ok_or_else(|| at_line(first, "expected NAME=value".into()))?;
        let name = strip_export(head).trim_end_matches([' ', '\t']);
        if !valid(name) {
            return Err(at_line(first, invalid_name(name)));
        }
        work(1);
        if !names.insert(name) {
            return Err(at_line(first, format!("{name} appears more than once")));
        }
        if out.len() == MAX_ENTRIES {
            return Err(Error::Invalid(format!(
                "line {first}: the file has more than {MAX_ENTRIES} entries"
            )));
        }

        let value_text = after_equals.trim_start_matches([' ', '\t']);
        let quote = value_text
            .chars()
            .next()
            .filter(|ch| matches!(ch, '"' | '\''));
        let (mut value, resume, next_line) = match quote {
            Some(quote) => {
                let value_start = offset_in(input, value_text) + 1;
                let (value, close) = quoted(input, value_start, quote, first)?;
                let tail_end = input[close..]
                    .find('\n')
                    .map_or(input.len(), |at| close + at);
                let tail = without_cr(&input[close..tail_end], tail_end < input.len());
                let trimmed_tail = tail.trim_start_matches([' ', '\t']);
                let close_line = first + newlines(&input[position..close]);
                if !(trimmed_tail.is_empty() || trimmed_tail.starts_with('#')) {
                    return Err(at_line(
                        close_line,
                        "unexpected text after the closing quote".into(),
                    ));
                }
                reject_lone_cr(tail, close_line)?;
                comments += usize::from(!trimmed_tail.is_empty());
                // A shell reads on when the `#` follows the closing quote directly.
                same_ends &=
                    !ends_differ(&input[value_start..close], Some(quote)) && !tail.starts_with('#');
                check_statement_lines(input, position, tail_end, first)?;
                (value, (tail_end + 1).min(input.len()), close_line + 1)
            }
            None => {
                reject_lone_cr(line, first)?;
                let bytes = after_equals.as_bytes();
                let comment = after_equals
                    .char_indices()
                    .find(|&(index, ch)| {
                        ch == '#' && index > 0 && matches!(bytes[index - 1], b' ' | b'\t')
                    })
                    .map_or(after_equals.len(), |(index, _)| index);
                comments += usize::from(comment < after_equals.len());
                same_ends &= !ends_differ(&after_equals[..comment], None);
                (
                    Zeroizing::new(
                        after_equals[..comment]
                            .trim_matches([' ', '\t'])
                            .to_string(),
                    ),
                    next,
                    first + 1,
                )
            }
        };

        out.push((name.to_string(), std::mem::take(&mut *value)));
        position = resume;
        line_number = next_line;
    }

    Ok(Read {
        entries: std::mem::take(&mut *out),
        comments,
        same_ends,
    })
}

fn at_line(line: usize, message: String) -> Error {
    Error::Invalid(format!("line {line}: {message}"))
}

/// The number of the line that holds byte `at`. For one error only: the parse counts its
/// lines as it goes.
fn line_of(input: &str, at: usize) -> usize {
    newlines(&input[..at]) + 1
}

fn newlines(text: &str) -> usize {
    work(text.len());
    text.bytes().filter(|&byte| byte == b'\n').count()
}

fn offset_in(input: &str, part: &str) -> usize {
    part.as_ptr() as usize - input.as_ptr() as usize
}

fn without_cr(line: &str, terminated: bool) -> &str {
    if terminated {
        line.strip_suffix('\r').unwrap_or(line)
    } else {
        line
    }
}

fn reject_lone_cr(line: &str, number: usize) -> Result<()> {
    if line.contains('\r') {
        return Err(at_line(
            number,
            "a carriage return without a line feed".into(),
        ));
    }
    Ok(())
}

fn check_length(line: &str, number: usize) -> Result<()> {
    if line.len() > MAX_LINE_BYTES {
        return Err(Error::Invalid(format!(
            "line {number} is longer than {} KiB",
            MAX_LINE_BYTES / 1024
        )));
    }
    Ok(())
}

fn check_statement_lines(input: &str, from: usize, to: usize, first: usize) -> Result<()> {
    for (index, line) in input[from..to].split('\n').enumerate() {
        check_length(line.strip_suffix('\r').unwrap_or(line), first + index)?;
    }
    Ok(())
}

fn strip_export(head: &str) -> &str {
    match head.strip_prefix("export") {
        Some(rest) if rest.starts_with([' ', '\t']) => rest.trim_start_matches([' ', '\t']),
        _ => head,
    }
}

/// A name is repeated in an error only when it looks like a name. Anything else could be
/// secret material.
fn invalid_name(name: &str) -> String {
    let plain = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_');
    if plain {
        format!("{name:?} is not a valid environment variable name (use A-Z, 0-9, _)")
    } else {
        "not a valid environment variable name (use A-Z, 0-9, _)".into()
    }
}

/// The text between the quotes that open just before `start`, and the index after the
/// closing quote. A double-quoted value is measured first, then decoded into one buffer of
/// that length.
fn quoted(
    input: &str,
    start: usize,
    quote: char,
    first: usize,
) -> Result<(Zeroizing<String>, usize)> {
    let unterminated = || at_line(first, "unterminated quote".into());
    if quote == '\'' {
        let end = input[start..].find('\'').ok_or_else(unterminated)?;
        let value = Zeroizing::new(input[start..start + end].to_string());
        return Ok((value, start + end + 1));
    }

    let mut length = 0;
    let close = decode(&input[start..], |ch| length += ch.len_utf8()).ok_or_else(unterminated)?;
    let mut value = Zeroizing::new(String::with_capacity(length));
    decode(&input[start..], |ch| value.push(ch));
    Ok((value, start + close + 1))
}

/// Decodes a double-quoted value from the start of `text`, one character at a time into
/// `push`. The index of the closing quote, or `None` when there is none.
fn decode(text: &str, mut push: impl FnMut(char)) -> Option<usize> {
    let mut chars = text.char_indices().peekable();
    while let Some((index, ch)) = chars.next() {
        match ch {
            '"' => return Some(index),
            '\\' => {
                let decoded = match chars.peek() {
                    Some((_, 'n')) => Some('\n'),
                    Some((_, 'r')) => Some('\r'),
                    Some((_, 't')) => Some('\t'),
                    Some((_, '"')) => Some('"'),
                    Some((_, '\\')) => Some('\\'),
                    _ => None,
                };
                match decoded {
                    Some(decoded) => {
                        push(decoded);
                        chars.next();
                    }
                    None => push('\\'),
                }
            }
            other => push(other),
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn counted<T>(run: impl FnOnce() -> T) -> (T, usize) {
        WORK.with(|work| work.set(0));
        let result = run();
        (result, WORK.with(std::cell::Cell::get))
    }

    /// CORE-R2-06 sweep: the dotenv text comes from a file that AKM did not write. Within the
    /// size and entry limits, `parse` does work linear in the size of the document: it
    /// numbers its lines as it goes, and finds a repeated name without a scan of the names
    /// before it. Proved by a count of the steps, not by a clock.
    #[test]
    fn parse_does_linear_work_on_a_document_within_the_limits() {
        let mut blank = "\n".repeat(MAX_BYTES - 64);
        blank.push_str("LAST=1\n");
        let (parsed, steps) = counted(|| parse(&blank));
        assert_eq!(parsed.unwrap().len(), 1);
        assert!(
            steps <= 2 * blank.len(),
            "{steps} steps for {} bytes",
            blank.len()
        );

        let names: String = (0..MAX_ENTRIES)
            .map(|index| format!("NAME_{index}=value\n"))
            .collect();
        let (parsed, steps) = counted(|| parse(&names));
        assert_eq!(parsed.unwrap().len(), MAX_ENTRIES);
        assert!(
            steps <= 2 * names.len(),
            "{steps} steps for {} bytes",
            names.len()
        );

        let quoted: String = (0..MAX_ENTRIES)
            .map(|index| format!("Q_{index}=\"a\nb\"\n"))
            .collect();
        let (parsed, steps) = counted(|| parse(&quoted));
        assert_eq!(parsed.unwrap().len(), MAX_ENTRIES);
        assert!(
            steps <= 2 * quoted.len(),
            "{steps} steps for {} bytes",
            quoted.len()
        );
    }

    /// The line numbers in errors stay right after the change to counting as it goes.
    #[test]
    fn errors_name_the_right_line_after_blank_lines_comments_and_multiline_values() {
        for (text, line) in [
            (
                "
# c
A=1
B=\"x
y\"

lower=2
",
                "line 7:",
            ),
            (
                "A=1
B=\"x
y\" junk
",
                "line 3:",
            ),
            (
                "A=1

A=2
",
                "line 3:",
            ),
            (
                "A=1
B=\"open

",
                "line 2:",
            ),
        ] {
            let message = parse(text).unwrap_err().to_string();
            assert!(message.contains(line), "{text:?}: {message}");
        }
    }
}
