<?php
/**
 * AirsurfX — synchro du carnet de cordes.
 *
 * Pas de comptes : un appareil génère une clé secrète, les autres la reçoivent
 * par QR code. Le carnet est rangé sous le SHA-256 de la clé, donc la clé
 * elle-même ne touche jamais le disque : qui lit le serveur ne peut pas
 * rejouer une clé pour lire un carnet.
 *
 * Contrepartie assumée : clé perdue = carnet perdu, et qui a la clé a le
 * carnet. C'est le bon compromis pour un carnet de spots, pas pour des
 * données sensibles.
 *
 * Routes :
 *   GET  api.php?op=pull&key=…            → {rev, doc}
 *   POST api.php?op=push  {key, doc, rev} → {rev}  ou 409 {rev, doc} si le
 *                                            serveur a bougé (le client fusionne
 *                                            et rejoue)
 *   POST api.php?op=offer {key}           → {code, ttl}  code d'appairage court
 *   POST api.php?op=claim {code}          → {key}        usage unique
 *
 * Pourquoi un code court : sur iPhone, l'app ajoutée à l'écran d'accueil a son
 * propre stockage, séparé de Safari, et un lien ou un QR s'ouvre TOUJOURS dans
 * Safari. Le seul moyen de faire entrer la clé dans l'app est de la taper — six
 * caractères plutôt que vingt-six.
 *
 * Le code n'est jamais stocké : le fichier est nommé par son SHA-256, et la clé
 * y est chiffrée avec une clé dérivée du code. Il expire en 10 minutes, sert
 * une fois, et les essais ratés sont limités par adresse IP — 2^30 codes
 * possibles contre 20 essais par quart d'heure.
 */

declare(strict_types=1);

const DATA_DIR   = __DIR__ . '/../../.airsurfx-data';
const MAX_BYTES  = 512 * 1024;     // un carnet raisonnable pèse quelques Ko
const MAX_DOCS   = 5000;           // garde-fou disque
const MIN_WRITE_INTERVAL = 1.0;    // secondes entre deux écritures d'un même carnet
const KEY_RE     = '/^[0-9A-HJ-NP-TV-Z]{26}$/';   // base32 Crockford, sans I L O U
const PAIR_TTL   = 600;            // secondes de validité d'un code d'appairage
const PAIR_LEN   = 6;
const PAIR_MAX_FAILS = 20;         // essais ratés par IP …
const PAIR_WINDOW    = 900;        // … sur cette fenêtre, en secondes
const CROCKFORD  = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

// Même origine en production. En développement, l'app tourne sur localhost.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $origin)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }

function fail(int $code, string $msg, array $extra = []): never {
    http_response_code($code);
    echo json_encode(['error' => $msg] + $extra, JSON_UNESCAPED_UNICODE);
    exit;
}

function pathFor(string $key): string {
    $h = hash('sha256', $key);
    // deux niveaux : évite des dizaines de milliers d'entrées dans un seul dossier
    $dir = DATA_DIR . '/' . substr($h, 0, 2) . '/' . substr($h, 2, 2);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir))
        fail(500, 'stockage indisponible');
    return $dir . '/' . substr($h, 4) . '.json';
}

function readDoc(string $file): array {
    if (!is_file($file)) return ['rev' => 0, 'doc' => null];
    $raw = @file_get_contents($file);
    if ($raw === false) fail(500, 'lecture impossible');
    $j = json_decode($raw, true);
    if (!is_array($j)) return ['rev' => 0, 'doc' => null];
    return ['rev' => (int)($j['rev'] ?? 0), 'doc' => $j['doc'] ?? null,
            'at' => (int)($j['at'] ?? 0)];
}

function countDocs(): int {
    $n = 0;
    foreach (glob(DATA_DIR . '/*/*/*.json') ?: [] as $_) $n++;
    return $n;
}

$op  = $_GET['op'] ?? '';
$key = $_GET['key'] ?? '';
$body = null;

if ($op === 'push' || $op === 'offer' || $op === 'claim') {
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > MAX_BYTES)
        fail(413, 'carnet trop volumineux (max ' . (MAX_BYTES / 1024) . ' Ko)');
    $body = json_decode($raw, true);
    if (!is_array($body)) fail(400, 'JSON invalide');
    $key = (string)($body['key'] ?? '');
}

function ensureDir(string $dir): void {
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir))
        fail(500, 'stockage indisponible');
}

/* ---------- appairage par code court ---------- */

/** saisie humaine → code canonique : majuscules, sans séparateurs, et les
    confusions usuelles de Crockford (O→0, I/L→1) */
function normCode(string $c): string {
    $c = strtoupper(preg_replace('/[\s\-·.]/u', '', $c));
    return strtr($c, ['O' => '0', 'I' => '1', 'L' => '1']);
}
function pairFile(string $code): string { return DATA_DIR . '/pair/' . hash('sha256', 'code|' . $code) . '.json'; }
function pairSecret(string $code): string { return hash('sha256', 'airsurfx-pair|' . $code, true); }

function purgePairs(): void {
    $now = time();
    foreach (glob(DATA_DIR . '/pair/*.json') ?: [] as $f) {
        $j = json_decode((string)@file_get_contents($f), true);
        $limit = str_starts_with(basename($f), 'ip-') ? ($j['since'] ?? 0) + PAIR_WINDOW : ($j['exp'] ?? 0);
        if ($limit < $now) @unlink($f);
    }
}

if ($op === 'offer' || $op === 'claim') {
    ensureDir(DATA_DIR . '/pair');
    if (!is_file(DATA_DIR . '/.htaccess'))
        @file_put_contents(DATA_DIR . '/.htaccess', "Require all denied\n");
    purgePairs();

    if ($op === 'offer') {
        if (!preg_match(KEY_RE, $key)) fail(400, 'clé de synchro invalide');
        do {
            $code = '';
            for ($i = 0; $i < PAIR_LEN; $i++) $code .= CROCKFORD[random_int(0, 31)];
            $file = pairFile($code);
        } while (is_file($file));
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        $box = sodium_crypto_secretbox($key, $nonce, pairSecret($code));
        @file_put_contents($file, json_encode(['exp' => time() + PAIR_TTL,
            'n' => base64_encode($nonce), 'b' => base64_encode($box)]), LOCK_EX);
        @chmod($file, 0600);
        echo json_encode(['code' => $code, 'ttl' => PAIR_TTL]);
        exit;
    }

    // claim
    $ipFile = DATA_DIR . '/pair/ip-' . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? '') . '.json';
    $ip = json_decode((string)@file_get_contents($ipFile), true) ?: ['n' => 0, 'since' => time()];
    if ($ip['n'] >= PAIR_MAX_FAILS) fail(429, 'trop d\'essais, réessaie dans un quart d\'heure');

    $code = normCode((string)($body['code'] ?? ''));
    $file = pairFile($code);
    $j = preg_match('/^[0-9A-HJ-NP-TV-Z]{' . PAIR_LEN . '}$/', $code) && is_file($file)
        ? json_decode((string)@file_get_contents($file), true) : null;
    $key = (is_array($j) && ($j['exp'] ?? 0) >= time())
        ? sodium_crypto_secretbox_open(base64_decode($j['b'] ?? ''), base64_decode($j['n'] ?? ''), pairSecret($code))
        : false;
    if ($key === false || !preg_match(KEY_RE, $key)) {
        $ip['n']++;
        @file_put_contents($ipFile, json_encode($ip), LOCK_EX);
        fail(404, 'code inconnu ou expiré');
    }
    @unlink($file);                          // usage unique
    echo json_encode(['key' => $key]);
    exit;
}

if (!preg_match(KEY_RE, $key)) fail(400, 'clé de synchro invalide');

if (!is_dir(DATA_DIR) && !@mkdir(DATA_DIR, 0700, true) && !is_dir(DATA_DIR))
    fail(500, 'stockage indisponible');
if (!is_file(DATA_DIR . '/.htaccess'))
    @file_put_contents(DATA_DIR . '/.htaccess', "Require all denied\n");

$file = pathFor($key);

if ($op === 'pull') {
    $cur = readDoc($file);
    echo json_encode(['rev' => $cur['rev'], 'doc' => $cur['doc']], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($op !== 'push') fail(404, 'route inconnue');

$doc = $body['doc'] ?? null;
if (!is_array($doc) || !isset($doc['ropes']) || !is_array($doc['ropes']))
    fail(400, 'carnet invalide');
if (count($doc['ropes']) > 2000) fail(413, 'trop de cordes');

$fp = @fopen($file, 'c+');
if ($fp === false) fail(500, 'écriture impossible');
if (!flock($fp, LOCK_EX)) { fclose($fp); fail(503, 'carnet occupé, réessayez'); }

$size = (int)(fstat($fp)['size'] ?? 0);
$cur  = ['rev' => 0, 'doc' => null, 'at' => 0];
if ($size > 0) {
    $raw = stream_get_contents($fp, $size, 0);
    $j = json_decode((string)$raw, true);
    if (is_array($j)) $cur = ['rev' => (int)($j['rev'] ?? 0), 'doc' => $j['doc'] ?? null,
                              'at' => (float)($j['at'] ?? 0)];
} elseif (countDocs() >= MAX_DOCS) {
    flock($fp, LOCK_UN); fclose($fp); @unlink($file);
    fail(507, 'stockage saturé');
}

$base = (int)($body['rev'] ?? 0);
if ($base !== $cur['rev']) {
    flock($fp, LOCK_UN); fclose($fp);
    fail(409, 'le carnet a changé côté serveur', ['rev' => $cur['rev'], 'doc' => $cur['doc']]);
}
if ($cur['at'] > 0 && microtime(true) - $cur['at'] < MIN_WRITE_INTERVAL) {
    flock($fp, LOCK_UN); fclose($fp);
    fail(429, 'trop d\'écritures, réessayez dans une seconde');
}

$next = ['rev' => $cur['rev'] + 1, 'at' => microtime(true), 'doc' => $doc];
$out  = json_encode($next, JSON_UNESCAPED_UNICODE);
if ($out === false) { flock($fp, LOCK_UN); fclose($fp); fail(400, 'carnet non encodable'); }

ftruncate($fp, 0); rewind($fp); fwrite($fp, $out); fflush($fp);
flock($fp, LOCK_UN); fclose($fp);
@chmod($file, 0600);

echo json_encode(['rev' => $next['rev']], JSON_UNESCAPED_UNICODE);
