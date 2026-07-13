import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from pcb_kicad_ipc_bridge import _transaction


class Text:
    def __init__(self, value):
        self.value = value


class Field:
    def __init__(self, value):
        self.text = Text(value)


class Footprint:
    def __init__(self):
        self.reference_field = Field("U1")
        self.value_field = Field("OLD")


class Project:
    def __init__(self, path):
        self.path = path


class Board:
    def __init__(self, project_path):
        self.name = "design.kicad_pcb"
        self.project = Project(project_path)
        self.footprint = Footprint()
        self.pushed = False
        self.dropped = False

    def get_project(self):
        return self.project

    def get_as_string(self):
        return f"board:{self.footprint.value_field.text.value}"

    def get_footprints(self):
        return [self.footprint]

    def begin_commit(self):
        return object()

    def update_items(self, _item):
        return None

    def push_commit(self, _commit, _message):
        self.pushed = True

    def drop_commit(self, _commit):
        self.dropped = True


class Kicad:
    def __init__(self, board):
        self.board = board

    def get_board(self):
        return self.board


class BridgeTransactionTest(unittest.TestCase):
    def test_applies_property_and_pushes_one_commit(self):
        with TemporaryDirectory() as directory:
            board = Board(str(Path(directory) / "design.kicad_pro"))
            result = _transaction(Kicad(board), {
                "targetPath": str(Path(directory) / "design.kicad_pcb"),
                "idempotencyKey": "idem:test",
                "edits": [{"op": "set-property", "target": "U1.Value", "value": "NEW"}],
            })
        self.assertTrue(result["validationPassed"])
        self.assertTrue(board.pushed)
        self.assertFalse(board.dropped)
        self.assertEqual(board.footprint.value_field.text.value, "NEW")

    def test_drops_commit_when_edit_is_unsupported(self):
        with TemporaryDirectory() as directory:
            board = Board(str(Path(directory) / "design.kicad_pro"))
            with self.assertRaises(NotImplementedError):
                _transaction(Kicad(board), {
                    "targetPath": str(Path(directory) / "design.kicad_pcb"),
                    "idempotencyKey": "idem:test",
                    "edits": [{"op": "connect-net", "target": "U1.1", "value": "GND"}],
                })
        self.assertTrue(board.dropped)
        self.assertFalse(board.pushed)


if __name__ == "__main__":
    unittest.main()
