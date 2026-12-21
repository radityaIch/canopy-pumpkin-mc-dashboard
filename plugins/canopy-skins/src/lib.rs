use pumpkin_plugin_api::{
    Context, EventHandler, EventPriority, EventRef, Plugin, PluginMetadata, Server, TextComponent,
    command::{
        Arg, ArgumentType, Command, CommandError, CommandNode, CommandSender, ConsumedArgs,
        StringType,
    },
    commands::CommandHandler,
    events::PlayerLoginEvent,
    permission::{Permission, PermissionDefault},
    player::PlayerSkin,
    register_plugin,
};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use wasip3::http::{
    client,
    types::{Fields, Request, RequestOptions, Response, Scheme},
};

struct Skins;
struct Select;
struct Clear;

fn account(name: &str) -> bool {
    (1..=16).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Serialize, Deserialize)]
struct Texture {
    value: String,
    signature: String,
}
#[derive(Serialize, Deserialize)]
struct Cached {
    saved: u64,
    texture: Texture,
}
fn cache_path(name: &str) -> PathBuf {
    PathBuf::from("data").join(format!("texture-{}.json", name.to_ascii_lowercase()))
}
fn choice_path(player: &pumpkin_plugin_api::Player) -> PathBuf {
    let id = player.get_id();
    PathBuf::from("data").join(format!("choice-{:016x}{:016x}", id.high, id.low))
}
fn save(path: &std::path::Path, bytes: &[u8]) -> io::Result<()> {
    let temp = path.with_extension("tmp");
    fs::write(&temp, bytes)?;
    fs::rename(temp, path)
}
async fn get(host: &str, path: &str) -> Option<Vec<u8>> {
    let options = RequestOptions::new();
    for result in [
        options.set_connect_timeout(Some(2_000_000_000)),
        options.set_first_byte_timeout(Some(2_000_000_000)),
        options.set_between_bytes_timeout(Some(2_000_000_000)),
    ] {
        result.ok()?;
    }
    let (tx, trailers) = wasip3::wit_future::new(|| Ok(None));
    drop(tx);
    let (request, _sent) = Request::new(Fields::new(), None, trailers, Some(options));
    request.set_scheme(Some(&Scheme::Https)).ok()?;
    request.set_authority(Some(host)).ok()?;
    request.set_path_with_query(Some(path)).ok()?;
    let response = client::send(request).await.ok()?;
    if response.get_status_code() != 200 {
        return None;
    }
    let (tx, done) = wasip3::wit_future::new(|| Ok(()));
    drop(tx);
    let (mut body, trailers) = Response::consume_body(response, done);
    let mut bytes = Vec::new();
    loop {
        let (_, chunk) = body.read(Vec::with_capacity(4096)).await;
        if chunk.is_empty() {
            break;
        }
        if bytes.len() + chunk.len() > 65536 {
            return None;
        }
        bytes.extend(chunk);
    }
    trailers.await.ok()?;
    Some(bytes)
}
async fn lookup(name: &str) -> Option<Texture> {
    #[derive(Deserialize)]
    struct Profile {
        id: String,
    }
    #[derive(Deserialize)]
    struct Property {
        name: String,
        value: String,
        signature: Option<String>,
    }
    #[derive(Deserialize)]
    struct Session {
        id: String,
        properties: Vec<Property>,
    }
    let profile: Profile = serde_json::from_slice(
        &get(
            "api.mojang.com",
            &format!("/users/profiles/minecraft/{name}"),
        )
        .await?,
    )
    .ok()?;
    if profile.id.len() != 32 || !profile.id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let session: Session = serde_json::from_slice(
        &get(
            "sessionserver.mojang.com",
            &format!("/session/minecraft/profile/{}?unsigned=false", profile.id),
        )
        .await?,
    )
    .ok()?;
    if !session.id.eq_ignore_ascii_case(&profile.id) {
        return None;
    }
    let prop = session
        .properties
        .into_iter()
        .find(|p| p.name == "textures" && !p.value.is_empty())?;
    Some(Texture {
        value: prop.value,
        signature: prop.signature.filter(|s| !s.is_empty())?,
    })
}
async fn texture(name: &str) -> Option<Texture> {
    if !account(name) {
        return None;
    }
    let path = cache_path(name);
    let cached: Option<Cached> = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    if cached
        .as_ref()
        .is_some_and(|c| now().saturating_sub(c.saved) < Duration::from_hours(12).as_secs())
    {
        return cached.map(|c| c.texture);
    }
    let Some(texture) = lookup(name).await else {
        return cached.map(|c| c.texture);
    };
    let entry = Cached {
        texture,
        saved: now(),
    };
    if let Ok(bytes) = serde_json::to_vec(&entry) {
        let _ = save(&path, &bytes);
    }
    Some(entry.texture)
}
impl EventHandler<PlayerLoginEvent> for Skins {
    async fn handle(&self, _server: Server, event: EventRef<'_, PlayerLoginEvent>) {
        let Ok(login) = event.get() else { return };
        let player = login.player;
        if login.cancelled || player.as_java().is_none() {
            return;
        }
        let selected = fs::read_to_string(choice_path(&player)).ok();
        if selected.is_none() && player.get_skin().is_some() {
            return;
        }
        if let Some(t) = texture(&selected.unwrap_or_else(|| player.get_name())).await {
            player.set_skin(&PlayerSkin {
                value: t.value,
                signature: Some(t.signature),
            });
        }
    }
}
impl CommandHandler for Select {
    async fn handle(
        &self,
        sender: CommandSender,
        _server: Server,
        args: ConsumedArgs,
    ) -> Result<i32, CommandError> {
        let Some(player) = sender.as_player().filter(|p| p.as_java().is_some()) else {
            return Err(CommandError::CommandFailed(TextComponent::text(
                "Java players only",
            )));
        };
        let Arg::Simple(name) = args.get_value("account") else {
            return Ok(0);
        };
        if texture(&name).await.is_none() {
            sender.send_message(TextComponent::text(
                "No signed skin available. Selection unchanged.",
            ));
            return Ok(0);
        }
        save(&choice_path(&player), name.as_bytes()).map_err(|_| {
            CommandError::CommandFailed(TextComponent::text("Cannot save selection"))
        })?;
        sender.send_message(TextComponent::text("Skin saved. Rejoin to apply it."));
        Ok(1)
    }
}
impl CommandHandler for Clear {
    async fn handle(
        &self,
        sender: CommandSender,
        _server: Server,
        _args: ConsumedArgs,
    ) -> Result<i32, CommandError> {
        let Some(player) = sender.as_player().filter(|p| p.as_java().is_some()) else {
            return Err(CommandError::CommandFailed(TextComponent::text(
                "Java players only",
            )));
        };
        if let Err(e) = fs::remove_file(choice_path(&player))
            && e.kind() != io::ErrorKind::NotFound
        {
            return Err(CommandError::CommandFailed(TextComponent::text(
                "Cannot clear selection",
            )));
        }
        sender.send_message(TextComponent::text(
            "Selection cleared. Rejoin to restore your skin.",
        ));
        Ok(1)
    }
}
impl Plugin for Skins {
    fn new() -> Self {
        Self
    }
    fn metadata(&self) -> PluginMetadata {
        PluginMetadata {
            name: "canopy-skins".into(),
            version: "0.1.0".into(),
            description: "Restore official Java skins".into(),
            authors: vec![],
            dependencies: vec![],
            permissions: vec!["fs.write.data".into(), "http.outbound".into()],
        }
    }
    async fn on_load(&self, ctx: Context) -> pumpkin_plugin_api::Result<()> {
        let node = "canopy-skins:skin";
        ctx.register_permission(&Permission {
            node: node.into(),
            description: "Select your own skin".into(),
            default: PermissionDefault::Allow,
            children: vec![],
        })?;
        let set = CommandNode::literal("set").then(
            CommandNode::argument("account", &ArgumentType::String(StringType::SingleWord))
                .execute(Select),
        );
        ctx.register_command(
            Command::new(&["skin".into()], "Select a Java skin")
                .then(set)
                .then(CommandNode::literal("clear").execute(Clear)),
            node.into(),
        )
        .await;
        ctx.register_event_handler::<PlayerLoginEvent, _>(Skins, EventPriority::Normal, true);
        Ok(())
    }
}
register_plugin!(Skins);
