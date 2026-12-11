# Airflow's REST API as the signed-in user: a tokenproxy preset, so no
# Python. The session is a browser's, kept current off-cluster (see the skill).
{ lib, ... }:
let
  inherit (lib) mkOption types;
  # Airflow under a context path (https://host/team) keeps it in every API path.
  contextPath = url:
    let m = builtins.match "[a-z]+://[^/]+(/.*)?" url;
    in if m == null || builtins.head m == null then "" else lib.removeSuffix "/" (builtins.head m);
  # `{one}` alone would be a scope placeholder matching any segment, so one name stays bare.
  under = base: names:
    let alts = if builtins.length names == 1 then builtins.head names else "{${lib.concatStringsSep "," names}}";
    in "${base}/api/v1/${alts}{,/**}";
in
{
  contribs.airflow = { config, ... }:
    let base = contextPath config.url; in
    {
      options = {
        url = mkOption {
          type = types.str;
          default = "";
          example = "https://airflow.example.com";
          description = ''
            The Airflow web server, with its context path if it has one; the agent reads its
            stable REST API (`/api/v1`). Empty leaves the provider off.
          '';
        };
        sessionSecret = mkOption {
          type = types.str;
          default = "airflow-session";
          description = ''
            Secret in the broker namespace whose key `session` is a signed-in browser
            session as JSON headers, e.g. `{"Cookie": "session=…", "User-Agent": "…"}`.
            For an Airflow behind single sign-on with no service account, something outside
            the cluster copies them from the user's browser; a gateway that binds the session
            to the browser needs its `User-Agent` too. Re-read on every request. With
            scooter-local's `local.refresh`, an expired session (a 401, or a redirect to sign
            in) makes the broker ask the host for a new one and retry once.
          '';
        };
      };

      config = {
        type = "tokenproxy";
        src = ./.;
        tokenproxy = {
          inherit (config) url;
          apiPrefixes = [ "${base}/api/v1/" ];
          credential = {
            kind = "multi-header";
            browserSession = true;
            secret = { name = config.sessionSecret; key = "session"; };
          };
        };
        # Every request is classified; the rules, not the proxy, decide what an agent may do.
        permissions.capabilities = {
          "read" = {
            description = "Read DAGs, runs, task instances and logs, DAG source, pools and the event log.";
            match = [ { method = "GET|HEAD"; path = "${base}/api/v1/**"; } ];
          };
          "variables.read" = {
            description = "Read Airflow Variables, which can hold SQL, config or secrets.";
            match = [ { method = "GET|HEAD"; path = under base [ "variables" ]; } ];
          };
          "secrets.read" = {
            description = "Read Airflow connections (with their passwords), config, users or roles.";
            match = [ { method = "GET|HEAD"; path = under base [ "connections" "config" "users" "roles" "permissions" ]; } ];
          };
          "write" = {
            description = "Change Airflow: trigger, clear, pause or mark runs, or edit variables, pools or connections.";
            match = [ { method = "POST|PUT|PATCH|DELETE"; path = "${base}/api/v1/**"; } ];
          };
        };
        # `rules.write = "deny"` makes it read-only; `"allow"` gives it the user's full access.
        permissions.rules = lib.mapAttrs (_: lib.mkDefault) {
          "read" = "allow";
          "variables.read" = "allow";
          "secrets.read" = "ask";
          "write" = "ask";
        };
        skills."scooter-airflow.md" = ./skills/scooter-airflow.md;
      };
    };
}
