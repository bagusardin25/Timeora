"""PyInstaller entry script (a package's __main__ cannot be the entry)."""

from timeora_scheduler.plugin import main

if __name__ == "__main__":
    main()
