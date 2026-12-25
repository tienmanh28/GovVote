-- Bản sao chỉ đọc của event đã đủ 64 confirmations. Xóa database rồi chạy lại luôn dựng được y như cũ.
-- Khóa (block_number, log_index) là duy nhất trên một chain, nên đọc lại một khoảng không ghi trùng.
-- Số uint256 lưu dạng chuỗi thập phân.
CREATE TABLE sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  identity TEXT NOT NULL,
  last_block INTEGER NOT NULL,
  last_hash TEXT,
  head INTEGER,
  updated_at INTEGER NOT NULL,
  error TEXT
);
CREATE TABLE proposals (
  block_number INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  proposer TEXT NOT NULL,
  description TEXT NOT NULL,
  actions TEXT NOT NULL,
  vote_start TEXT NOT NULL,
  vote_end TEXT NOT NULL,
  PRIMARY KEY (block_number, log_index)
) WITHOUT ROWID;
CREATE INDEX proposals_by_id ON proposals (proposal_id);
CREATE TABLE votes (
  block_number INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  voter TEXT NOT NULL,
  support INTEGER NOT NULL,
  weight TEXT NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (block_number, log_index)
) WITHOUT ROWID;
CREATE INDEX votes_by_proposal ON votes (proposal_id, block_number, log_index);
CREATE INDEX votes_by_voter ON votes (voter, block_number, log_index);
CREATE TABLE lifecycle (
  block_number INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  proposal_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  eta TEXT,
  PRIMARY KEY (block_number, log_index)
) WITHOUT ROWID;
CREATE INDEX lifecycle_by_proposal ON lifecycle (proposal_id);
CREATE INDEX lifecycle_by_tx ON lifecycle (tx_hash);
CREATE TABLE executions (
  block_number INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  call_index INTEGER NOT NULL,
  target TEXT NOT NULL,
  value TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (block_number, log_index)
) WITHOUT ROWID;
