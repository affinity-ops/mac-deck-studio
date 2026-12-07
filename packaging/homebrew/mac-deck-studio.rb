cask "mac-deck-studio" do
  arch arm: "arm64", intel: "x64"

  version "2.3.0"
  sha256 arm:   "6e3c3088e0ca31f5dd382a83554351b162f420838add60cfbd2d29444d83e1ee",
         intel: "f05d44c6d46f283693e16bc9c1536b5c0140d63b3711b6921e3ba22182f5f0d0"

  url "https://github.com/affinity-ops/mac-deck-studio/releases/download/v#{version}/Mac-Deck-Studio-#{version}-#{arch}.dmg"
  name "Mac Deck Studio"
  desc "Visual macOS Stream Deck studio, Adobe/OBS/Home Assistant Addon engine, iPad Web PWA & Echo Show 5 bridge"
  homepage "https://github.com/affinity-ops/mac-deck-studio"

  depends_on macos: ">= :big_sur"

  app "Mac Deck Studio.app"

  zap trash: [
    "~/Library/Application Support/Mac Deck Studio",
    "~/Library/Preferences/uk.co.affinitysmartai.macdeckstudio.plist",
  ]
end
