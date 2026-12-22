CREATE TABLE salesinfo_data_scope (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  purpose TEXT NOT NULL CHECK (purpose IN ('work', 'demo'))
);
