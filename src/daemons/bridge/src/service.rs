use crate::generated::common::*;
use crate::generated::service::*;
use log::error;
use std::thread;
use std::time::Duration;
use toolbox::Request;

const TIMEOUT: Duration = Duration::from_secs(600);

const SELF_UPDATE: &str = "self-update";

pub struct Bridge {
    script: &'static str,
    // for self-update, the app's name
    app: Option<String>,
}

fn app_name(origin: &str) -> Option<&str> {
    let name = origin.strip_prefix("http://")?.strip_suffix(".localhost")?;
    let ok = !name.is_empty()
        && !name.starts_with(['-', '.'])
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.');
    ok.then_some(name)
}

fn words_for(app: Option<&str>, mut words: Vec<String>) -> Result<Vec<String>, String> {
    if let Some(app) = app {
        if words.is_empty() {
            return Err("No verb".into());
        }
        words.insert(1, app.to_string());
    }
    Ok(words)
}

fn run(script: &'static str, words: &[String]) -> Result<String, Failure> {
    let request = Request::script(script, words)?;
    let answer = flipfull_remote::ask(&request, Some(TIMEOUT)).map_err(|f| {
        error!("{} {}: {}", script, words.first().map_or("", String::as_str), f);
        f
    })?;
    Ok(answer.text()?)
}

impl BridgeMethods for Bridge {
    fn run(&mut self, responder: BridgeRunResponder, words: Vec<String>) {
        let script = self.script;
        let app = self.app.clone();
        thread::spawn(move || {
            flipfull_remote::settle!(
                responder,
                words_for(app.as_deref(), words).map_err(Failure::from).and_then(|w| run(script, &w))
            )
        });
    }
}

flipfull_remote::remote_service!(Bridge: FlipfullBridge, |origin| match origin.as_str() {
    "http://flipfull.localhost" => Bridge { script: "flipfull", app: None },
    "http://ostore.localhost" => Bridge { script: "store", app: None },
    _ => Bridge {
        script: SELF_UPDATE,
        app: Some(app_name(&origin).ok_or_else(|| format!("{} isn't an installed app", origin))?.to_string()),
    },
});
