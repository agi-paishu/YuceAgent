use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct AuthRuntimeState(AtomicBool);

impl AuthRuntimeState {
    fn login(&self, username: &str, password: &str) -> Result<(), String> {
        if username != "admin" || password != "admin" {
            return Err("账号或密码不正确。".into());
        }
        self.0.store(true, Ordering::Relaxed);
        Ok(())
    }

    fn active(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

#[tauri::command]
pub fn local_login(
    state: State<'_, AuthRuntimeState>,
    username: String,
    password: String,
) -> Result<(), String> {
    state.login(username.trim(), &password)
}

#[tauri::command]
pub fn local_session_active(state: State<'_, AuthRuntimeState>) -> bool {
    state.active()
}

pub fn require_authorized_for_business(app: &AppHandle) -> Result<(), String> {
    if app.state::<AuthRuntimeState>().active() {
        Ok(())
    } else {
        Err("请先登录客户端。".into())
    }
}

#[cfg(test)]
mod tests {
    use super::AuthRuntimeState;

    #[test]
    fn local_login_requires_both_default_credentials() {
        let state = AuthRuntimeState::default();
        assert!(!state.active());
        assert!(state.login("admin", "wrong").is_err());
        assert!(state.login("wrong", "admin").is_err());
        assert!(!state.active());
        assert!(state.login("admin", "admin").is_ok());
        assert!(state.active());
        assert!(!AuthRuntimeState::default().active());
    }
}
