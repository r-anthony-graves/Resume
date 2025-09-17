document.addEventListener('DOMContentLoaded', () => {
    // Element selectors
    const gridItems = document.querySelectorAll('.grid-item');
    const resumeCards = document.querySelectorAll('.resume-card');
    const modal = document.getElementById('resumeModal');

    // Animation setup for grid items and resume cards
    const setupAnimations = (elements) => {
        if (!('IntersectionObserver' in window)) {
            elements.forEach(el => el.classList.add('visible'));
            return;
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry, index) => {
                if (entry.isIntersecting) {
                    setTimeout(() => {
                        entry.target.classList.add('visible');
                    }, index * 100);
                }
            });
        }, { threshold: 0.1 });

        elements.forEach(el => observer.observe(el));
    };

    // Initialize animations
    if (gridItems.length) setupAnimations(gridItems);
    if (resumeCards.length) setupAnimations(resumeCards);

    // Modal handling
    if (modal) {
        const modalContent = document.querySelector('.resume-modal-content');

        // Position click handler
        resumeCards.forEach(card => {
            card.addEventListener('click', async () => {
                const positionId = card.getAttribute('position-id');
                if (!positionId) return;

                try {
                    const response = await fetch(`/api/positions/${positionId}/`);
                    if (!response.ok) throw new Error('Failed to fetch position data');
                    const data = await response.json();

                    // Update modal content
                    document.getElementById('modalPeriod').textContent = data.period;
                    document.getElementById('modalTitle').textContent = data.title;
                    document.getElementById('modalCompany').textContent = data.company;
                    document.getElementById('modalLocation').textContent = data.location;
                    document.getElementById('modalTeamSize').textContent = data.team_size;
                    document.getElementById('modalDepartment').textContent = data.department;
                    document.getElementById('modalLocationType').textContent = data.location_type;

                    // Update skills
                    if (data.skills && data.skills.length) {
                        const skillsHtml = data.skills
                            .map(skill => `<span class="resume-skill">${skill.name}</span>`)
                            .join('');
                        document.getElementById('modalSkills').innerHTML = skillsHtml;
                    }

                    // Update projects
                    if (data.projects && data.projects.length) {
                        const projectsHtml = data.projects
                            .map(project => `
                                <div class="bg-gray-50 rounded-lg p-4 mb-4">
                                    <h4 class="font-medium mb-2">${project.name}</h4>
                                    <p class="text-[#2F3F4A]">${project.description}</p>
                                </div>
                            `)
                            .join('');
                        document.getElementById('modalProjects').innerHTML = projectsHtml;
                    }

                    // Show modal
                    modal.classList.add('active');
                    document.body.style.overflow = 'hidden';

                } catch (error) {
                    console.error('Error fetching position details:', error);
                }
            });
        });

        // Close modal handlers
        const closeModal = () => {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        };

        // Close on backdrop click
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });

        // Close on escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeModal();
        });

        // Prevent modal content clicks from closing
        if (modalContent) {
            modalContent.addEventListener('click', (e) => {
                e.stopPropagation();
            });
        }
    }

    // Navigation active state
    const navLinks = document.querySelectorAll('.nav-link');
    const currentPath = window.location.pathname;

    navLinks.forEach(link => {
        const href = link.getAttribute('href');
        if (href === currentPath) {
            link.classList.add('text-[#5A7A8C]');
            link.classList.remove('text-[#1E2A32]');
        }
    });
});