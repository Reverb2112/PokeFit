// PokéFit Web App - Main JavaScript

// =============================================================================
// STATE MANAGEMENT
// =============================================================================

const AppState = {
    userProgress: null,
    allPokemon: [],
    isLoading: false,
    currentView: 'dashboard',
    selectedWorkoutType: 'strength'
};

// =============================================================================
// LOCAL STORAGE & DATA PERSISTENCE
// =============================================================================

const Storage = {
    save(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
        } catch (e) {
            console.error('Failed to save to localStorage:', e);
        }
    },

    load(key) {
        try {
            const data = localStorage.getItem(key);
            return data ? JSON.parse(data) : null;
        } catch (e) {
            console.error('Failed to load from localStorage:', e);
            return null;
        }
    },

    remove(key) {
        try {
            localStorage.removeItem(key);
        } catch (e) {
            console.error('Failed to remove from localStorage:', e);
        }
    }
};

// =============================================================================
// POKEMON API
// =============================================================================

const PokemonAPI = {
    baseUrl: 'https://pokeapi.co/api/v2',
    
    async fetchPokemon(id) {
        try {
            const response = await fetch(`${this.baseUrl}/pokemon/${id}`);
            if (!response.ok) throw new Error('Failed to fetch Pokemon');
            const data = await response.json();
            
            // Fetch species data for evolution chain
            const speciesResponse = await fetch(data.species.url);
            const speciesData = await speciesResponse.json();
            
            // Fetch evolution chain
            const evolutionResponse = await fetch(speciesData.evolution_chain.url);
            const evolutionData = await evolutionResponse.json();
            
            // Parse evolution chain
            const evolutionChain = this.parseEvolutionChain(evolutionData.chain, id);
            
            // Get generation from species URL
            const generation = parseInt(speciesData.generation.url.split('/').slice(-2, -1)[0]);
            
            return {
                id: data.id,
                name: data.name,
                sprite: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/animated/${data.id}.gif`,
                types: data.types.map(t => t.type.name),
                height: data.height,
                weight: data.weight,
                stats: data.stats.map(s => ({
                    name: s.stat.name,
                    value: s.base_stat
                })),
                evolutionChain,
                generation
            };
        } catch (error) {
            console.error(`Error fetching Pokemon ${id}:`, error);
            return null;
        }
    },
    
    parseEvolutionChain(chain, currentId) {
        const evolutions = [];
        let current = chain;
        let foundCurrent = false;
        
        const traverse = (node) => {
            const id = parseInt(node.species.url.split('/').slice(-2, -1)[0]);
            
            if (foundCurrent && evolutions.length === 0) {
                evolutions.push({
                    id,
                    name: node.species.name
                });
            }
            
            if (id === currentId) {
                foundCurrent = true;
            }
            
            if (node.evolves_to.length > 0 && foundCurrent && evolutions.length === 0) {
                traverse(node.evolves_to[0]);
            }
        };
        
        traverse(current);
        return evolutions;
    },
    
    async loadAllPokemon() {
        const cached = Storage.load('allPokemon');
        if (cached && cached.length === 807) {
            return cached;
        }
        
        // Load Pokemon in batches
        const pokemon = [];
        const batchSize = 50;
        const totalPokemon = 807; // Gen 1-7
        
        for (let i = 1; i <= totalPokemon; i += batchSize) {
            const batch = [];
            const end = Math.min(i + batchSize - 1, totalPokemon);
            
            for (let j = i; j <= end; j++) {
                batch.push(this.fetchPokemon(j));
            }
            
            const results = await Promise.all(batch);
            pokemon.push(...results.filter(p => p !== null));
            
            // Update loading progress
            const progress = Math.round((pokemon.length / totalPokemon) * 100);
            updateLoadingProgress(progress);
        }
        
        Storage.save('allPokemon', pokemon);
        return pokemon;
    }
};

// =============================================================================
// USER PROGRESS
// =============================================================================

const UserProgress = {
    create(trainerName, starterPokemonId) {
        return {
            trainerName,
            starterPokemonId,
            hasCompletedOnboarding: true,
            totalWorkouts: 0,
            currentStreak: 0,
            longestStreak: 0,
            lastWorkoutDate: null,
            unlockedPokemonIds: [starterPokemonId],
            buddyPokemonId: starterPokemonId,
            buddyWorkouts: 0
        };
    },
    
    load() {
        return Storage.load('userProgress');
    },
    
    save(progress) {
        Storage.save('userProgress', progress);
        AppState.userProgress = progress;
    },
    
    logWorkout(activity) {
        const progress = AppState.userProgress;
        const today = new Date().toDateString();
        const lastWorkout = progress.lastWorkoutDate ? new Date(progress.lastWorkoutDate).toDateString() : null;
        
        // Update workout count
        progress.totalWorkouts++;
        
        // Update buddy workouts
        progress.buddyWorkouts++;
        
        // Check for evolution (every 50 workouts)
        let evolved = false;
        let evolutionPokemon = null;
        
        if (progress.buddyWorkouts >= 50) {
            const buddy = AppState.allPokemon.find(p => p.id === progress.buddyPokemonId);
            if (buddy && buddy.evolutionChain.length > 0) {
                const nextEvolution = buddy.evolutionChain[0];
                progress.buddyPokemonId = nextEvolution.id;
                progress.buddyWorkouts = 0;
                progress.unlockedPokemonIds.push(nextEvolution.id);
                evolved = true;
                evolutionPokemon = AppState.allPokemon.find(p => p.id === nextEvolution.id);
            } else {
                // Reset if final form
                progress.buddyWorkouts = 0;
            }
        }
        
        // Update streak
        let streakBroken = false;
        if (lastWorkout === today) {
            // Same day workout, don't update streak
        } else if (lastWorkout) {
            const lastDate = new Date(progress.lastWorkoutDate);
            const daysSince = Math.floor((new Date() - lastDate) / (1000 * 60 * 60 * 24));
            
            if (daysSince === 1) {
                // Consecutive day
                progress.currentStreak++;
            } else {
                // Streak broken
                streakBroken = true;
                progress.currentStreak = 1;
            }
        } else {
            progress.currentStreak = 1;
        }
        
        if (progress.currentStreak > progress.longestStreak) {
            progress.longestStreak = progress.currentStreak;
        }
        
        progress.lastWorkoutDate = new Date().toISOString();
        
        // Check for 7-day streak unlock
        const newlyUnlocked = [];
        if (progress.currentStreak % 7 === 0 && progress.currentStreak > 0) {
            // Unlock a random Pokemon
            const availablePokemon = AppState.allPokemon
                .filter(p => !progress.unlockedPokemonIds.includes(p.id))
                .filter(p => p.id <= 807); // Only Gen 1-7
            
            if (availablePokemon.length > 0) {
                const randomPokemon = availablePokemon[Math.floor(Math.random() * availablePokemon.length)];
                progress.unlockedPokemonIds.push(randomPokemon.id);
                newlyUnlocked.push(randomPokemon);
            }
        }
        
        this.save(progress);
        
        // Show celebration if needed
        if (evolved || newlyUnlocked.length > 0 || streakBroken) {
            showCelebration({
                newlyUnlocked,
                evolved,
                evolutionPokemon,
                streakBroken,
                newStreak: progress.currentStreak
            });
        }
        
        return progress;
    },
    
    selectBuddy(pokemonId) {
        const progress = AppState.userProgress;
        progress.buddyPokemonId = pokemonId;
        progress.buddyWorkouts = 0;
        this.save(progress);
    }
};

// =============================================================================
// UI RENDERING
// =============================================================================

const UI = {
    showView(viewName) {
        // Hide all views
        document.querySelectorAll('.view').forEach(view => {
            view.style.display = 'none';
        });
        
        // Show selected view
        const view = document.getElementById(`${viewName}-view`);
        if (view) {
            view.style.display = 'block';
        }
        
        // Update navigation
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        
        const activeBtn = document.querySelector(`[data-view="${viewName}"]`);
        if (activeBtn) {
            activeBtn.classList.add('active');
        }
        
        AppState.currentView = viewName;
        
        // Render view content
        if (viewName === 'dashboard') {
            this.renderDashboard();
        } else if (viewName === 'pokedex') {
            this.renderPokedex();
        }
    },
    
    renderDashboard() {
        const progress = AppState.userProgress;
        
        // Update header
        document.getElementById('dashboard-trainer-name').textContent = progress.trainerName.toUpperCase();
        
        // Update stats
        document.getElementById('total-workouts').textContent = progress.totalWorkouts;
        document.getElementById('current-streak').textContent = progress.currentStreak;
        document.getElementById('unlocked-pokemon').textContent = progress.unlockedPokemonIds.length;
        document.getElementById('completion-percentage').textContent = 
            `${Math.round((progress.unlockedPokemonIds.length / 807) * 100)}%`;
        
        // Render buddy card
        this.renderBuddyCard();
        
        // Render next unlock card
        this.renderNextUnlockCard();
        
        // Render recent captures
        this.renderRecentCaptures();
    },
    
    renderBuddyCard() {
        const progress = AppState.userProgress;
        const buddy = AppState.allPokemon.find(p => p.id === progress.buddyPokemonId);
        const container = document.getElementById('buddy-card');
        
        if (!buddy) {
            container.innerHTML = `
                <div class="card-header">
                    <svg viewBox="0 0 24 24" class="header-icon" style="color: var(--pink);">
                        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="currentColor"/>
                    </svg>
                    <p class="pixel-text label">BUDDY POKÉMON</p>
                </div>
                <button class="btn-change-buddy" onclick="showSelectBuddy()">
                    <svg viewBox="0 0 24 24" style="width: 20px; height: 20px;">
                        <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z" fill="currentColor"/>
                    </svg>
                    <span class="pixel-text">SELECT BUDDY</span>
                </button>
            `;
            return;
        }
        
        const hasEvolution = buddy.evolutionChain.length > 0;
        const progressPercent = (progress.buddyWorkouts / 50) * 100;
        
        container.innerHTML = `
            <div class="card-header">
                <div>
                    <p class="pixel-text label">BUDDY POKÉMON</p>
                    <h3 class="pixel-text" style="font-size: 16px; margin-top: 4px;">${buddy.name.toUpperCase()}</h3>
                </div>
                <svg viewBox="0 0 24 24" class="header-icon" style="color: var(--pink);">
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="currentColor"/>
                </svg>
            </div>
            <div class="buddy-content">
                <div class="buddy-image">
                    <img src="${buddy.sprite}" alt="${buddy.name}">
                </div>
                <div class="buddy-evolution">
                    ${hasEvolution ? `
                        <div class="evolution-header">
                            <span class="pixel-text">EVOLUTION</span>
                            <span class="pixel-text">${progress.buddyWorkouts}/50</span>
                        </div>
                        <div class="progress-bar">
                            <div class="progress-fill" style="width: ${progressPercent}%"></div>
                        </div>
                        <div class="evolution-next">
                            <svg viewBox="0 0 24 24">
                                <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z" fill="currentColor"/>
                            </svg>
                            <span class="pixel-text">${buddy.evolutionChain[0].name.toUpperCase()}</span>
                        </div>
                    ` : `
                        <div class="evolution-header">
                            <span class="pixel-text" style="color: var(--green);">
                                <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; display: inline-block; vertical-align: middle;">
                                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor"/>
                                </svg>
                                FINAL FORM
                            </span>
                        </div>
                    `}
                </div>
            </div>
            <button class="btn-change-buddy" onclick="showSelectBuddy()">
                <svg viewBox="0 0 24 24" style="width: 20px; height: 20px;">
                    <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z" fill="currentColor"/>
                </svg>
                <span class="pixel-text">CHANGE BUDDY</span>
            </button>
        `;
    },
    
    renderNextUnlockCard() {
        const progress = AppState.userProgress;
        const container = document.getElementById('next-unlock-card');
        
        const daysInStreak = progress.currentStreak % 7;
        const daysUntilUnlock = 7 - daysInStreak;
        const progressPercent = (daysInStreak / 7) * 100;
        
        container.innerHTML = `
            <div class="card-header">
                <div>
                    <p class="pixel-text label">NEXT UNLOCK</p>
                    <h3 class="pixel-text" style="font-size: 14px; margin-top: 4px;">RANDOM POKÉMON</h3>
                </div>
                <svg viewBox="0 0 24 24" class="header-icon" style="color: var(--purple);">
                    <path d="M20 6h-2.18c.11-.31.18-.65.18-1 0-1.66-1.34-3-3-3-1.05 0-1.96.54-2.5 1.35l-.5.67-.5-.68C10.96 2.54 10.05 2 9 2 7.34 2 6 3.34 6 5c0 .35.07.69.18 1H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-5-2c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zM9 4c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm11 15H4v-2h16v2zm0-5H4V8h5.08L7 10.83 8.62 12 11 8.76l1-1.36 1 1.36L15.38 12 17 10.83 14.92 8H20v6z" fill="currentColor"/>
                </svg>
            </div>
            <div class="mystery-pokemon">❓</div>
            <div class="unlock-progress">
                <div class="progress-text">
                    <span class="pixel-text">7-DAY STREAK</span>
                    <span class="pixel-text">${daysInStreak}/7</span>
                </div>
                <div class="progress-bar">
                    <div class="progress-fill" style="width: ${progressPercent}%; background: var(--purple);"></div>
                </div>
                <p class="pixel-text days-remaining">${daysUntilUnlock} DAYS TO GO</p>
            </div>
        `;
    },
    
    renderRecentCaptures() {
        const progress = AppState.userProgress;
        const container = document.getElementById('recent-captures-grid');
        
        const recentIds = progress.unlockedPokemonIds.slice(-6).reverse();
        const recentPokemon = recentIds.map(id => AppState.allPokemon.find(p => p.id === id)).filter(p => p);
        
        if (recentPokemon.length === 0) {
            container.innerHTML = '<p class="pixel-text label" style="grid-column: 1/-1; text-align: center; padding: 40px 0;">NO POKÉMON YET</p>';
            return;
        }
        
        container.innerHTML = recentPokemon.map(pokemon => `
            <div class="mini-pokemon-card">
                <img src="${pokemon.sprite}" alt="${pokemon.name}">
                <p class="pixel-text">${pokemon.name.toUpperCase()}</p>
            </div>
        `).join('');
    },
    
    renderPokedex(filter = '', region = '') {
        const progress = AppState.userProgress;
        const container = document.getElementById('pokemon-grid');
        
        // Update progress display
        document.getElementById('pokedex-count').textContent = 
            `CAUGHT: ${progress.unlockedPokemonIds.length}/807`;
        document.getElementById('pokedex-percentage').textContent = 
            `${Math.round((progress.unlockedPokemonIds.length / 807) * 100)}%`;
        document.getElementById('pokedex-progress-fill').style.width = 
            `${(progress.unlockedPokemonIds.length / 807) * 100}%`;
        
        // Filter Pokemon
        let filteredPokemon = AppState.allPokemon.filter(p => p.id <= 807);
        
        if (region) {
            const regionRanges = {
                '1': [1, 151],
                '2': [152, 251],
                '3': [252, 386],
                '4': [387, 493],
                '5': [494, 649],
                '6': [650, 721],
                '7': [722, 807]
            };
            const [start, end] = regionRanges[region];
            filteredPokemon = filteredPokemon.filter(p => p.id >= start && p.id <= end);
        }
        
        if (filter) {
            const searchTerm = filter.toLowerCase();
            filteredPokemon = filteredPokemon.filter(p => 
                p.name.toLowerCase().includes(searchTerm) || 
                p.id.toString().includes(searchTerm)
            );
        }
        
        container.innerHTML = filteredPokemon.map(pokemon => {
            const isUnlocked = progress.unlockedPokemonIds.includes(pokemon.id);
            return `
                <div class="pokemon-card ${isUnlocked ? 'unlocked' : 'locked'}" 
                     onclick="${isUnlocked ? `showPokemonDetail(${pokemon.id})` : ''}"
                     style="${isUnlocked ? 'cursor: pointer;' : 'cursor: default;'}">
                    <p class="pixel-text pokemon-number">NO.${String(pokemon.id).padStart(3, '0')}</p>
                    <div class="pokemon-sprite">
                        <img src="${pokemon.sprite}" alt="${pokemon.name}">
                    </div>
                    <p class="pixel-text pokemon-name">${pokemon.name.toUpperCase()}</p>
                    ${isUnlocked ? `
                        <svg viewBox="0 0 24 24" class="unlock-indicator">
                            <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor"/>
                        </svg>
                    ` : `
                        <svg viewBox="0 0 24 24" class="lock-indicator">
                            <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" fill="currentColor"/>
                        </svg>
                    `}
                </div>
            `;
        }).join('');
    }
};

// =============================================================================
// EVENT HANDLERS
// =============================================================================

function setupEventListeners() {
    // Onboarding
    document.querySelectorAll('.starter-card').forEach(card => {
        card.addEventListener('click', () => {
            document.querySelectorAll('.starter-card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');
        });
    });
    
    document.getElementById('start-journey').addEventListener('click', () => {
        const trainerName = document.getElementById('trainer-name').value.trim();
        const selectedStarter = document.querySelector('.starter-card.selected');
        
        if (!trainerName || !selectedStarter) {
            const errorMsg = document.getElementById('error-message');
            errorMsg.style.display = 'flex';
            setTimeout(() => {
                errorMsg.style.display = 'none';
            }, 3000);
            return;
        }
        
        const starterId = parseInt(selectedStarter.dataset.id);
        const progress = UserProgress.create(trainerName, starterId);
        UserProgress.save(progress);
        
        showMainApp();
    });
    
    // Navigation
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const view = btn.dataset.view;
            UI.showView(view);
        });
    });
    
    // Workout form
    document.querySelectorAll('.workout-type-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.workout-type-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            AppState.selectedWorkoutType = btn.dataset.type;
        });
    });
    
    // Set default date to today
    document.getElementById('workout-date').valueAsDate = new Date();
    
    document.getElementById('log-workout-btn').addEventListener('click', () => {
        const duration = parseInt(document.getElementById('workout-duration').value);
        const date = document.getElementById('workout-date').value;
        const exercises = document.getElementById('workout-exercises').value;
        const notes = document.getElementById('workout-notes').value;
        
        if (!duration || duration <= 0) {
            alert('Please enter a valid duration');
            return;
        }
        
        const activity = {
            workoutType: AppState.selectedWorkoutType,
            durationMinutes: duration,
            date: date ? new Date(date).toISOString() : new Date().toISOString(),
            exercises,
            notes
        };
        
        UserProgress.logWorkout(activity);
        
        // Clear form
        document.getElementById('workout-duration').value = '';
        document.getElementById('workout-exercises').value = '';
        document.getElementById('workout-notes').value = '';
        
        // Update dashboard
        UI.renderDashboard();
        
        // Show success feedback
        alert('Workout logged successfully! 🎉');
    });
    
    // Pokédex filters
    document.getElementById('region-filter').addEventListener('change', (e) => {
        const search = document.getElementById('pokemon-search').value;
        UI.renderPokedex(search, e.target.value);
    });
    
    document.getElementById('pokemon-search').addEventListener('input', (e) => {
        const region = document.getElementById('region-filter').value;
        UI.renderPokedex(e.target.value, region);
    });
    
    // Modal close buttons
    document.getElementById('close-pokemon-detail').addEventListener('click', () => {
        document.getElementById('pokemon-detail-modal').style.display = 'none';
    });
    
    document.getElementById('close-select-buddy').addEventListener('click', () => {
        document.getElementById('select-buddy-modal').style.display = 'none';
    });
    
    // Close modals on background click
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.style.display = 'none';
            }
        });
    });
}

// =============================================================================
// CELEBRATION & MODALS
// =============================================================================

function showCelebration(data) {
    const modal = document.getElementById('celebration-modal');
    const content = document.getElementById('celebration-content');
    
    let html = '<div class="celebration-emoji">🎉</div>';
    
    if (data.evolved && data.evolutionPokemon) {
        html += `
            <h2 class="pixel-text celebration-title">EVOLUTION!</h2>
            <div class="celebration-pokemon">
                <img src="${data.evolutionPokemon.sprite}" alt="${data.evolutionPokemon.name}">
            </div>
            <h3 class="pixel-text celebration-pokemon-name">${data.evolutionPokemon.name.toUpperCase()}</h3>
            <p class="pixel-text label">BUDDY EVOLVED!</p>
        `;
    }
    
    if (data.newlyUnlocked.length > 0) {
        html += `
            <h2 class="pixel-text celebration-title" style="margin-top: 20px;">7-DAY STREAK!</h2>
            <p class="pixel-text label" style="color: var(--green); margin-bottom: 16px;">NEW POKÉMON!</p>
            <div class="celebration-grid">
                ${data.newlyUnlocked.map(pokemon => `
                    <div class="celebration-card">
                        <img src="${pokemon.sprite}" alt="${pokemon.name}">
                        <p class="pixel-text">${pokemon.name.toUpperCase()}</p>
                        <p class="pixel-text label">NO.${String(pokemon.id).padStart(3, '0')}</p>
                    </div>
                `).join('')}
            </div>
        `;
    }
    
    if (data.streakBroken) {
        html += `
            <div style="margin-top: 20px; padding: 16px; background: rgba(255, 59, 48, 0.15); border-radius: 12px;">
                <p class="pixel-text" style="font-size: 10px; color: var(--red); margin-bottom: 8px;">STREAK RESET!</p>
                <p style="font-size: 12px; color: var(--red);">Starting fresh at ${data.newStreak} day(s)</p>
            </div>
        `;
    }
    
    html += `
        <button class="btn-primary btn-celebration" onclick="document.getElementById('celebration-modal').style.display='none'">
            <span class="pixel-text">OK!</span>
        </button>
    `;
    
    content.innerHTML = html;
    modal.style.display = 'flex';
}

function showPokemonDetail(pokemonId) {
    const pokemon = AppState.allPokemon.find(p => p.id === pokemonId);
    if (!pokemon) return;
    
    const modal = document.getElementById('pokemon-detail-modal');
    const content = document.getElementById('pokemon-detail-content');
    
    const getStatColor = (value) => {
        if (value < 50) return 'low';
        if (value < 80) return 'medium';
        if (value < 110) return 'high';
        if (value < 150) return 'very-high';
        return 'excellent';
    };
    
    content.innerHTML = `
        <div class="pokemon-detail-header">
            <div class="pokemon-detail-info">
                <div>
                    <p class="pixel-text pokemon-detail-number">NO.${String(pokemon.id).padStart(3, '0')}</p>
                    <h2 class="pixel-text pokemon-detail-name">${pokemon.name.toUpperCase()}</h2>
                </div>
            </div>
        </div>
        <div class="pokemon-detail-content">
            <div class="pokemon-detail-sprite">
                <img src="${pokemon.sprite}" alt="${pokemon.name}">
            </div>
            
            <div class="pokemon-types">
                ${pokemon.types.map(type => `
                    <span class="pixel-text type-badge type-${type}">${type.toUpperCase()}</span>
                `).join('')}
            </div>
            
            <div class="physical-stats">
                <div class="physical-stat">
                    <p class="pixel-text label">HEIGHT</p>
                    <p class="pixel-text">${(pokemon.height / 10).toFixed(1)}M</p>
                </div>
                <div class="physical-stat">
                    <p class="pixel-text label">WEIGHT</p>
                    <p class="pixel-text">${(pokemon.weight / 10).toFixed(1)}KG</p>
                </div>
            </div>
            
            <div class="base-stats">
                <h3 class="pixel-text">BASE STATS</h3>
                ${pokemon.stats.map(stat => `
                    <div class="stat-row">
                        <div class="stat-header">
                            <span class="pixel-text stat-name">${stat.name.replace('-', ' ')}</span>
                            <span class="pixel-text stat-value">${stat.value}</span>
                        </div>
                        <div class="stat-bar">
                            <div class="stat-bar-fill ${getStatColor(stat.value)}" style="width: ${(stat.value / 255) * 100}%"></div>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
    
    modal.style.display = 'flex';
}

function showSelectBuddy() {
    const modal = document.getElementById('select-buddy-modal');
    const grid = document.getElementById('select-buddy-grid');
    const progress = AppState.userProgress;
    
    const unlockedPokemon = progress.unlockedPokemonIds
        .map(id => AppState.allPokemon.find(p => p.id === id))
        .filter(p => p);
    
    grid.innerHTML = unlockedPokemon.map(pokemon => `
        <div class="pokemon-card unlocked" onclick="selectBuddy(${pokemon.id})">
            <p class="pixel-text pokemon-number">NO.${String(pokemon.id).padStart(3, '0')}</p>
            <div class="pokemon-sprite">
                <img src="${pokemon.sprite}" alt="${pokemon.name}">
            </div>
            <p class="pixel-text pokemon-name">${pokemon.name.toUpperCase()}</p>
        </div>
    `).join('');
    
    modal.style.display = 'flex';
}

function selectBuddy(pokemonId) {
    UserProgress.selectBuddy(pokemonId);
    document.getElementById('select-buddy-modal').style.display = 'none';
    UI.renderDashboard();
}

// =============================================================================
// APP INITIALIZATION
// =============================================================================

function updateLoadingProgress(progress) {
    const loadingText = document.querySelector('.loading-screen p');
    if (loadingText) {
        loadingText.textContent = `LOADING POKÉDEX... ${progress}%`;
    }
}

function showMainApp() {
    document.getElementById('onboarding-view').style.display = 'none';
    document.getElementById('main-views').style.display = 'block';
    UI.showView('dashboard');
}

async function initializeApp() {
    // Show loading screen
    document.getElementById('loading-screen').style.display = 'flex';
    document.getElementById('app').style.display = 'none';
    
    try {
        // Load Pokemon data
        AppState.allPokemon = await PokemonAPI.loadAllPokemon();
        
        // Load user progress
        const progress = UserProgress.load();
        
        // Hide loading screen
        document.getElementById('loading-screen').style.display = 'none';
        document.getElementById('app').style.display = 'block';
        
        if (progress && progress.hasCompletedOnboarding) {
            // Show main app
            AppState.userProgress = progress;
            showMainApp();
        } else {
            // Show onboarding
            document.getElementById('onboarding-view').style.display = 'block';
        }
        
        // Setup event listeners
        setupEventListeners();
        
    } catch (error) {
        console.error('Failed to initialize app:', error);
        alert('Failed to load app. Please refresh the page.');
    }
}

// Start the app when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}
