use crate::error::AppError;

pub(crate) fn audio_form(
    boundary: &str,
    model: &str,
    filename: &str,
    mime: &str,
    audio: &[u8],
) -> Vec<u8> {
    let mime = mime.split(';').next().unwrap_or("audio/webm").trim();
    let mut body = Vec::new();
    body.extend(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n"
        )
        .into_bytes(),
    );
    body.extend(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .into_bytes(),
    );
    body.extend_from_slice(audio);
    body.extend(format!("\r\n--{boundary}--\r\n").into_bytes());
    body
}

pub(crate) fn filename_for(mime: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "audio/wav" | "audio/x-wav" => "clip.wav",
        "audio/mpeg" | "audio/mp3" => "clip.mp3",
        "audio/mp4" | "audio/m4a" => "clip.m4a",
        "audio/ogg" => "clip.ogg",
        _ => "clip.webm",
    }
}

pub(crate) fn parse_transcript(body: &str) -> Result<String, AppError> {
    let parsed: Transcript = serde_json::from_str(body).map_err(|_| {
        crate::security::record("speech transcript could not be read");
        AppError::ProviderUnavailable
    })?;
    Ok(parsed.text.trim().to_string())
}

#[derive(serde::Deserialize)]
struct Transcript {
    text: String,
}

#[cfg(test)]
mod tests {
    use super::{audio_form, filename_for, parse_transcript};

    #[test]
    fn the_form_carries_the_clip_and_names_no_file_path() {
        let audio = b"RIFF-CLIP-MARKER";
        let body = audio_form(
            "bound",
            "whisper-1",
            "clip.webm",
            "audio/webm;codecs=opus",
            audio,
        );
        let text = String::from_utf8(body.clone()).unwrap();
        assert!(text.contains("name=\"model\""));
        assert!(text.contains("whisper-1"));
        assert!(text.contains("filename=\"clip.webm\""));
        assert!(text.contains("audio/webm"));
        assert!(!text.contains("Users"));
        assert!(body.windows(audio.len()).any(|window| window == audio));
        assert_eq!(filename_for("audio/wav"), "clip.wav");
    }

    #[test]
    fn a_transcript_is_trimmed_and_a_bad_body_is_refused() {
        assert_eq!(
            parse_transcript("{\"text\":\"  hello there  \"}").unwrap(),
            "hello there"
        );
        assert!(parse_transcript("nope").is_err());
    }
}
