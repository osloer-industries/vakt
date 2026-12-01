class Vakt < Formula
  desc "Secure MCP runtime — policy, audit, registry, multi-provider sync"
  homepage "https://github.com/tn819/vakt"
  version "0.11.3"

  on_macos do
    on_arm do
      url "https://github.com/tn819/vakt/releases/download/v0.11.3/vakt-0.11.3-darwin-arm64.tar.gz"
      sha256 "4b76f6f0bd8dabc45e927c9d304582d909dddc335e10494ac0aaa73952597820"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/tn819/vakt/releases/download/v0.11.3/vakt-0.11.3-linux-x86_64.tar.gz"
      sha256 "6ad0b3724e07f3b47714605b8b01add3a5dfb6c3bf9a3c8c299ddd4b86f6121b"
    end
  end

  def install
    bin.install "vakt"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/vakt --version")
  end
end
