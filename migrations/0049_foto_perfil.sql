-- Foto de perfil do aluno, mostrada dentro do brasão do rank.
-- `photo_id` é um código aleatório, trocado a cada envio: é ele que vai no endereço da imagem, nunca o id do aluno.
-- `data` é um JPEG quadrado pequeno (o app recorta e reduz antes de enviar), em base64.
CREATE TABLE IF NOT EXISTS profile_photos (
  student_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
